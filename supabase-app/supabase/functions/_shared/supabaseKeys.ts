export function getDefaultSupabaseKey(name: string): string | undefined {
  const rawKeys = Deno.env.get(name);
  if (!rawKeys) return undefined;

  let keys: unknown;
  try {
    keys = JSON.parse(rawKeys);
  } catch (error) {
    console.error(`Invalid JSON in ${name}:`, error);
    return undefined;
  }

  if (typeof keys !== 'object' || keys === null || !('default' in keys)) return undefined;
  const key = keys.default;
  return typeof key === 'string' && key.length > 0 ? key : undefined;
}
