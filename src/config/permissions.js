/**
 * Centralized permission catalogue.
 * Format: `<group>.<ability>` e.g. "products.create".
 * Frontend checks are UX only — the backend remains the security authority.
 * Synced with backend config/sbs.php permission_groups.
 */
export const PERMISSION_GROUPS = [
  { key: "dashboard", abilities: ["view"] },
  { key: "products", abilities: ["view", "create", "update", "delete", "export"] },
  { key: "categories", abilities: ["view", "create", "update", "delete"] },
  { key: "brands", abilities: ["view", "create", "update", "delete"] },
  { key: "customers", abilities: ["view", "create", "update", "delete", "export"] },
  { key: "suppliers", abilities: ["view", "create", "update", "delete"] },
  { key: "sales", abilities: ["view", "create"] },
  { key: "orders", abilities: ["view", "update", "delete", "approve"] },
  { key: "refunds", abilities: ["view", "create", "approve"] },
  { key: "purchases", abilities: ["view", "create", "update", "delete", "approve"] },
  { key: "inventory", abilities: ["view", "adjust", "transfer"] },
  { key: "expenses", abilities: ["view", "create", "update", "delete", "approve"] },
  { key: "users", abilities: ["view", "create", "update", "delete"] },
  { key: "roles", abilities: ["view", "create", "update", "delete", "manage"] },
  { key: "branches", abilities: ["view", "create", "update", "delete"] },
  { key: "reports", abilities: ["view", "export"] },
  { key: "settings", abilities: ["view", "update", "financial"] },
  { key: "bakong", abilities: ["update"] },
  { key: "payments", abilities: ["view", "approve", "reject"] },
  { key: "invitations", abilities: ["view", "create", "delete"] },
];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.abilities.map((a) => `${g.key}.${a}`));

export function hasPermission(granted = [], permission) {
  if (!permission) return true;
  if (granted.includes("*")) return true;
  const list = Array.isArray(permission) ? permission : [permission];
  return list.some((p) => granted.includes(p));
}
