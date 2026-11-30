export type ObjectiveComment = {
  id: string;
  objectiveId: string;
  body: string;
  createdBy: string;
  // Display name of the author, so the owner sees who left the feedback
  authorName: string;
  createdAt: Date;
  resolvedBy: string | null;
  resolvedAt: Date | null;
};
