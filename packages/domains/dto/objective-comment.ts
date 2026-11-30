export type CreateObjectiveCommentRequest = {
  body: string;
};

export type ObjectiveCommentFilter = {
  // true = only resolved, false = only open; leave out for both
  resolved?: boolean;
};
