import { beforeEach, describe, expect, test } from "bun:test";
import { ChecklistActionType } from "shared/constants/checklistActionType.ts";
import { KennelState } from "shared/constants/kennelState.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { createFakeDb, type FakeDb, type Row } from "../test/fakeDb.ts";
import {
  completeChecklistAction,
  createChecklistTasks,
  InvalidChecklistActionError,
  uncompleteChecklistAction,
} from "./kennelPrepChecklists.ts";
import { markKennelNeedsReset } from "./kennelResets.ts";

const ADMIN = "admin-1";
const VOLUNTEER = "volunteer-1";

let db: FakeDb;
let kennel5: Row;
let kennel6: Row;
let pepsi: Row;

beforeEach(() => {
  db = createFakeDb();
  kennel5 = db.insert("kennel", { number: 5, state: KennelState.NeedsReset });
  kennel6 = db.insert("kennel", { number: 6, state: KennelState.Occupied });
  pepsi = db.insert("cat", { name: "Pepsi", kennelId: kennel6.id, active: true });
});

// The scope's own example: "reset kennel 5 → move Pepsi to kennel 5 → reset kennel 6".
async function postScopeExample() {
  const checklist = await createChecklistTasks(db.tx, {
    locationId: 1,
    createdById: ADMIN,
    actions: [
      { actionType: ChecklistActionType.ResetKennel, kennelId: kennel5.id },
      { actionType: ChecklistActionType.MoveCat, kennelId: kennel5.id, catId: pepsi.id },
      { actionType: ChecklistActionType.ResetKennel, kennelId: kennel6.id },
    ],
  });
  const notification = db.insert("notification", {
    type: NotificationType.Manual,
    title: "Prep for arrival",
    checklistId: checklist.id,
  });
  const actions = checklist.actions as Row[];
  return { checklist, notification, actions };
}

const complete = (action: Row) =>
  completeChecklistAction(db.tx, { checklistActionId: action.id, actorId: VOLUNTEER });

describe("createChecklistTasks", () => {
  test("stores the steps in the order given, starting at 0", async () => {
    const { actions } = await postScopeExample();

    expect(actions.map((a) => [a.order, a.actionType])).toEqual([
      [0, ChecklistActionType.ResetKennel],
      [1, ChecklistActionType.MoveCat],
      [2, ChecklistActionType.ResetKennel],
    ]);
  });

  test("fills unused targets with null", async () => {
    const checklist = await createChecklistTasks(db.tx, {
      locationId: 1,
      createdById: ADMIN,
      actions: [{ actionType: ChecklistActionType.FreeText, description: "Sweep the floor" }],
    });

    expect((checklist.actions as Row[])[0]).toMatchObject({
      kennelId: null,
      catId: null,
      kennelMatesId: null,
      description: "Sweep the floor",
      completed: false,
    });
  });
});

describe("completeChecklistAction ordering", () => {
  test("rejects a step while an earlier step is still incomplete", async () => {
    const { actions } = await postScopeExample();

    await expect(complete(actions[1]!)).rejects.toBeInstanceOf(InvalidChecklistActionError);
    expect(pepsi.kennelId).toBe(kennel6.id);
    expect(db.get("checklistAction", actions[1]!.id).completed).toBe(false);
  });

  test("rejects completing the same step twice", async () => {
    const { actions } = await postScopeExample();
    await complete(actions[0]!);

    await expect(complete(actions[0]!)).rejects.toThrow("already completed");
  });

  test("records who completed each step and when", async () => {
    const { actions } = await postScopeExample();

    await complete(actions[0]!);

    const done = db.get("checklistAction", actions[0]!.id);
    expect(done).toMatchObject({ completed: true, completedById: VOLUNTEER });
    expect(done.completedAt).toBeInstanceOf(Date);
  });

  test("the notification stays open until the last step, then resolves", async () => {
    const { actions, notification } = await postScopeExample();

    await complete(actions[0]!);
    await complete(actions[1]!);
    expect(notification.resolved).toBe(false);

    await complete(actions[2]!);
    expect(notification).toMatchObject({ resolved: true, resolvedById: VOLUNTEER });
  });
});

describe("completeChecklistAction side effects", () => {
  test("a reset step marks the kennel Ready", async () => {
    const { actions } = await postScopeExample();

    await complete(actions[0]!);

    expect(kennel5.state).toBe(KennelState.Ready);
  });

  test("a move step moves the cat and occupies the destination but doesn't flag the old kennel", async () => {
    const { actions } = await postScopeExample();
    await complete(actions[0]!);

    await complete(actions[1]!);

    expect(pepsi.kennelId).toBe(kennel5.id);
    expect(kennel5.state).toBe(KennelState.Occupied);
    expect(kennel6.state).toBe(KennelState.Occupied);
    expect(db.where("notification", { type: NotificationType.KennelNeedsReset })).toHaveLength(0);
    expect(db.where("activityLog", { entityType: "Cat", entityId: pepsi.id })).toEqual([
      expect.objectContaining({ description: "Moved from kennel 6 to kennel 5" }),
    ]);
  });

  test("a move step into an occupied kennel is rejected", async () => {
    const checklist = await createChecklistTasks(db.tx, {
      locationId: 1,
      createdById: ADMIN,
      actions: [{ actionType: ChecklistActionType.MoveCat, kennelId: kennel5.id, catId: pepsi.id }],
    });
    db.insert("cat", { kennelId: kennel5.id, active: true });

    await expect(complete((checklist.actions as Row[])[0]!)).rejects.toThrow(
      "Destination kennel is already occupied",
    );
    expect(pepsi.kennelId).toBe(kennel6.id);
  });

  test("a move step can move a group", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel6.id });
    db.insert("cat", { kennelMatesId: kennelMates.id });
    pepsi.kennelId = null;
    const checklist = await createChecklistTasks(db.tx, {
      locationId: 1,
      createdById: ADMIN,
      actions: [
        {
          actionType: ChecklistActionType.MoveCat,
          kennelId: kennel5.id,
          kennelMatesId: kennelMates.id,
        },
      ],
    });

    await complete((checklist.actions as Row[])[0]!);

    expect(kennelMates.kennelId).toBe(kennel5.id);
  });

  test("a free-text step has no side effect beyond being checked off", async () => {
    const checklist = await createChecklistTasks(db.tx, {
      locationId: 1,
      createdById: ADMIN,
      actions: [{ actionType: ChecklistActionType.FreeText, description: "Sweep" }],
    });

    await complete((checklist.actions as Row[])[0]!);

    expect(kennel5.state).toBe(KennelState.NeedsReset);
    expect(db.rows("activityLog")).toHaveLength(0);
  });

  test("a reset step on a kennel that's still occupied is rejected", async () => {
    const checklist = await createChecklistTasks(db.tx, {
      locationId: 1,
      createdById: ADMIN,
      actions: [{ actionType: ChecklistActionType.ResetKennel, kennelId: kennel6.id }],
    });

    await expect(complete((checklist.actions as Row[])[0]!)).rejects.toBeInstanceOf(
      InvalidChecklistActionError,
    );
    expect(kennel6.state).toBe(KennelState.Occupied);
  });

  // Regression: a reset step used to leave the kennel's "needs reset" notification open.
  test("a reset step resolves the kennel's open Kennel Needs Reset notification", async () => {
    kennel5.state = KennelState.Occupied;
    await markKennelNeedsReset(db.tx, kennel5.id, ADMIN);
    const { actions } = await postScopeExample();

    await complete(actions[0]!);

    expect(
      db.where("notification", {
        type: NotificationType.KennelNeedsReset,
        kennelId: kennel5.id,
        resolved: false,
      }),
    ).toHaveLength(0);
  });

  // Regression: the move step used to put a cat that had left the roster back into a kennel.
  test("a move step for a cat that has since left the roster is rejected", async () => {
    const { actions } = await postScopeExample();
    await complete(actions[0]!);
    pepsi.active = false;
    pepsi.kennelId = null;

    await expect(complete(actions[1]!)).rejects.toBeInstanceOf(InvalidChecklistActionError);
    expect(pepsi.kennelId).toBeNull();
    expect(kennel5.state).toBe(KennelState.Ready);
  });
});

const undo = (action: Row) =>
  uncompleteChecklistAction(db.tx, { checklistActionId: action.id, actorId: VOLUNTEER });

describe("uncompleteChecklistAction", () => {
  test("undoing the last step reopens it and the checklist's notification", async () => {
    const { notification, actions } = await postScopeExample();
    for (const action of actions) await complete(action);
    expect(notification.resolved).toBe(true);

    await undo(actions[2]!);

    expect(db.get("checklistAction", actions[2]!.id)).toMatchObject({
      completed: false,
      completedById: null,
      completedAt: null,
    });
    expect(notification).toMatchObject({ resolved: false, resolvedAt: null, resolvedById: null });
    expect(kennel6.state).toBe(KennelState.NeedsReset);
  });

  test("rejects undoing a step when a later step is already done", async () => {
    const checklist = await createChecklistTasks(db.tx, {
      locationId: 1,
      createdById: ADMIN,
      actions: [
        { actionType: ChecklistActionType.FreeText, description: "Sweep" },
        { actionType: ChecklistActionType.FreeText, description: "Mop" },
      ],
    });
    const [sweep, mop] = checklist.actions as Row[];
    await complete(sweep!);
    await complete(mop!);

    await expect(undo(sweep!)).rejects.toThrow(InvalidChecklistActionError);
    await undo(mop!);
    await undo(sweep!);
    expect(db.get("checklistAction", sweep!.id).completed).toBe(false);
  });

  test("undoing a move step puts the cat back and empties the kennel it moved into", async () => {
    const { actions, notification } = await postScopeExample();
    await complete(actions[0]!);
    await complete(actions[1]!);
    expect(db.get("checklistAction", actions[1]!.id).movedFromKennelId).toBe(kennel6.id);

    await undo(actions[1]!);

    expect(pepsi.kennelId).toBe(kennel6.id);
    expect(kennel6.state).toBe(KennelState.Occupied);
    // Step 0 had just reset kennel 5, so it's Ready again for the move.
    expect(kennel5.state).toBe(KennelState.Ready);
    expect(db.get("checklistAction", actions[1]!.id)).toMatchObject({
      completed: false,
      movedFromKennelId: null,
    });
    expect(notification.resolved).toBe(false);
    expect(db.where("activityLog", { entityType: "Cat", entityId: pepsi.id }).at(-1)).toMatchObject(
      { description: "Moved from kennel 5 to kennel 6" },
    );
  });

  test("won't undo a move once the cat has moved again", async () => {
    const { actions } = await postScopeExample();
    await complete(actions[0]!);
    await complete(actions[1]!);
    const kennel7 = db.insert("kennel", { number: 7, state: KennelState.Ready });
    pepsi.kennelId = kennel7.id;

    await expect(undo(actions[1]!)).rejects.toThrow("moved again");
    expect(db.get("checklistAction", actions[1]!.id).completed).toBe(true);
  });

  test("won't undo a move once the kennel it left has been filled", async () => {
    const { actions } = await postScopeExample();
    await complete(actions[0]!);
    await complete(actions[1]!);
    db.insert("cat", { name: "Sprite", kennelId: kennel6.id, active: true });

    await expect(undo(actions[1]!)).rejects.toThrow("kennel 6 has been filled");
  });

  test("a move ticked before undo existed can't be undone here", async () => {
    const { actions } = await postScopeExample();
    await complete(actions[0]!);
    await complete(actions[1]!);
    db.get("checklistAction", actions[1]!.id).movedFromKennelId = null;

    await expect(undo(actions[1]!)).rejects.toThrow("post a new move request");
  });

  test("rejects undoing a reset step once the kennel is no longer Ready", async () => {
    const { actions } = await postScopeExample();
    await complete(actions[0]!);
    kennel5.state = KennelState.Occupied;

    await expect(undo(actions[0]!)).rejects.toThrow("no longer empty");
    expect(db.get("checklistAction", actions[0]!.id).completed).toBe(true);
  });

  test("rejects undoing a step that isn't done", async () => {
    const { actions } = await postScopeExample();

    await expect(undo(actions[0]!)).rejects.toThrow("is not completed");
  });
});
