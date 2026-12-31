import { durationText } from "../../lib/duration.js";
import { WEBHOOK_CONDITIONS } from "../../views/rules/rules.js";

export const CONDITIONS = {
  ...WEBHOOK_CONDITIONS,
  bot_new: [
    "New signal clusters",
    "A signal cluster Cap hasn't seen on this key in the last 90 days",
    "Detection",
    "bot",
  ],
};

export const TRIGGER_LABELS = Object.fromEntries(
  Object.entries(CONDITIONS).map(([id, [label]]) => [id, label]),
);

export const DIGEST_LABELS = {
  0: "As it happens",
  60: "Every minute",
  300: "Every 5 minutes",
  900: "Every 15 minutes",
  3600: "Every hour",
};

export const digestText = (seconds) =>
  DIGEST_LABELS[seconds] ?? `Every ${durationText(seconds)}`;

export const DELIVERY_LABELS = {
  "cap.test": "Test message",
  "cap.update": "Update",
  "cap.security": "Security notice",
  "cap.instance": "Server event",
  "cap.config_changed": "Settings change",
  "cap.entity": "Block list change",
  "cap.review": "Review agent run",
};
