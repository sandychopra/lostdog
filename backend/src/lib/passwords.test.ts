import { describe, expect, test } from "bun:test";
import {
  assertPasswordNotCompromised,
  COMPROMISED_PASSWORD_MESSAGE,
  PasswordCheckError,
} from "./passwords.ts";

const prod = { NODE_ENV: "production" };

describe("assertPasswordNotCompromised", () => {
  test("passes a password that isn't in a breach", async () => {
    await expect(
      assertPasswordNotCompromised("fine", async () => false, prod),
    ).resolves.toBeUndefined();
  });

  test("refuses a breached password with a 400", async () => {
    const error = await assertPasswordNotCompromised("password123", async () => true, prod).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(PasswordCheckError);
    expect((error as PasswordCheckError).status).toBe(400);
    expect((error as PasswordCheckError).message).toBe(COMPROMISED_PASSWORD_MESSAGE);
  });

  test("fails closed with a 503 when the check itself fails", async () => {
    const error = await assertPasswordNotCompromised(
      "anything",
      async () => {
        throw new Error("network down");
      },
      prod,
    ).catch((e: unknown) => e);

    expect((error as PasswordCheckError).status).toBe(503);
  });

  test("never calls the real service under bun test", async () => {
    let called = false;
    await assertPasswordNotCompromised(
      "anything",
      async () => {
        called = true;
        return true;
      },
      { NODE_ENV: "test" },
    );

    expect(called).toBe(false);
  });
});
