/** Adds a live example next to the declared 200 schema instead of replacing it. */
export const addExample = (op: { responses: Record<string, any> }, example: unknown): void => {
  const content = (op.responses["200"].content ??= {});
  content["application/json"] = { ...content["application/json"], example };
};
