export function assertJSON(
  value: unknown,
  ancestors = new Set<object>(),
): void {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return;
  if (!value || typeof value !== "object" || ancestors.has(value))
    throw new Error("Response and arguments must contain only JSON values.");
  if (
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== Array.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    throw new Error("Expected plain JSON values.");
  ancestors.add(value);
  if (Object.getOwnPropertySymbols(value).length)
    throw new Error("Expected plain JSON values.");
  for (const [key, descriptor] of Object.entries(
    Object.getOwnPropertyDescriptors(value),
  )) {
    if (Array.isArray(value) && key === "length") continue;
    if (!("value" in descriptor))
      throw new Error("Expected plain JSON values.");
    assertJSON(descriptor.value, ancestors);
  }
  ancestors.delete(value);
}
