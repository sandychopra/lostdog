import { Bug, Lightbulb } from "lucide-react";
import {
  FEEDBACK_STATUS_LABELS,
  FeedbackStatus,
  FeedbackType,
  type FeedbackPriority,
} from "shared/constants/feedback.ts";
import { Badge } from "./ui/badge";

export interface FeedbackUser {
  id: string;
  name: string;
  /** The dev team, who triage feedback. */
  isSuperAdmin: boolean;
}

export interface FeedbackSummary {
  id: number;
  type: FeedbackType;
  title: string;
  description: string;
  status: FeedbackStatus;
  priority: FeedbackPriority | null;
  internalNotes?: string | null;
  pageUrl: string | null;
  userAgent: string | null;
  submittedById: string;
  submittedBy: FeedbackUser;
  statusChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FeedbackListItem extends FeedbackSummary {
  _count: { comments: number; attachments: number };
}

export interface FeedbackComment {
  id: number;
  authorId: string;
  author: FeedbackUser;
  body: string;
  createdAt: string;
}

export interface FeedbackAttachment {
  id: number;
  uploadedById: string;
}

export interface FeedbackDetail extends FeedbackSummary {
  comments: FeedbackComment[];
  attachments: FeedbackAttachment[];
}

export const formatFeedbackDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export const formatFeedbackDateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function FeedbackTypeBadge({ type }: { type: FeedbackType }) {
  const Icon = type === FeedbackType.Bug ? Bug : Lightbulb;
  return (
    <Badge variant="outline" className="gap-1">
      <Icon className="size-3" aria-hidden="true" />
      {type === FeedbackType.Bug ? "Bug" : "Enhancement"}
    </Badge>
  );
}

const STATUS_VARIANTS: Record<FeedbackStatus, "default" | "secondary" | "warning" | "outline"> = {
  New: "warning",
  UnderReview: "secondary",
  Planned: "default",
  Done: "outline",
  WontDo: "outline",
};

export function FeedbackStatusBadge({ status }: { status: FeedbackStatus }) {
  return <Badge variant={STATUS_VARIANTS[status]}>{FEEDBACK_STATUS_LABELS[status]}</Badge>;
}

export function FeedbackPriorityBadge({ priority }: { priority: FeedbackPriority | null }) {
  if (!priority) return null;
  return (
    <Badge variant={priority === "High" ? "destructive" : "secondary"}>{priority} priority</Badge>
  );
}

/** The page someone was on when they opened Feedback, passed as router state. */
export interface FeedbackLinkState {
  from?: string;
}
