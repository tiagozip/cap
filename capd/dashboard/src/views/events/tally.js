export const allowedOf = (x) =>
  Math.max(0, (x.passed ?? x.challenges + x.solved + x.verified) - x.flagged);

export const rejectedOf = (x) => x.rejected ?? x.failed;
