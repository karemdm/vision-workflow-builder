/**
 * Reads the flat properties of a block's params JSON schema into the fields the fallback form draws: string,
 * number or integer (with bounds), boolean and enum. Anything else is `unsupported` and shown read-only. The schema
 * stays the source of truth; no bound is hard-coded here.
 */

/** The widget a field gets. */
export type FieldKind = "string" | "number" | "integer" | "boolean" | "enum" | "unsupported";

/** One parameter of a block. */
export interface SchemaField {
  name: string;
  /** The schema's generated title, the label when the block has no translation. */
  title: string;
  kind: FieldKind;
  /** Whether `null` is allowed (`anyOf [x, null]`): an empty field means no value. */
  nullable: boolean;
  default: unknown;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  maxLength?: number;
  options: string[];
}

type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);

const numberAt = (node: Node, key: string): number | undefined => (typeof node[key] === "number" ? node[key] : undefined);

/**
 * Follows a local `$ref` (`#/$defs/Name`) and lets the referring node's own keys win.
 * @param node - The node.
 * @param root - The whole schema.
 * @returns The resolved node.
 */
function resolve(node: Node, root: Node): Node {
  if (typeof node.$ref !== "string" || !node.$ref.startsWith("#/")) {
    return node;
  }
  const target = node.$ref
    .slice(2)
    .split("/")
    .reduce<unknown>((current, part) => (isNode(current) ? current[part] : undefined), root);
  const rest = Object.fromEntries(Object.entries(node).filter(([key]) => key !== "$ref"));
  return isNode(target) ? { ...target, ...rest } : rest;
}

/**
 * Picks the widget of a resolved node.
 * @param node - The node.
 * @returns Its kind.
 */
function kindOf(node: Node): FieldKind {
  if (Array.isArray(node.enum) && node.enum.every((option) => typeof option === "string")) {
    return "enum";
  }
  const kinds: readonly FieldKind[] = ["string", "number", "integer", "boolean"];
  return kinds.find((kind) => node.type === kind) ?? "unsupported";
}

/**
 * Describes one property.
 * @param name - The parameter name.
 * @param raw - Its schema node.
 * @param root - The whole schema.
 * @returns The field.
 */
export function readField(name: string, raw: Node, root: Node): SchemaField {
  const own = resolve(raw, root);
  const variants = Array.isArray(own.anyOf) ? own.anyOf.filter(isNode).map((variant) => resolve(variant, root)) : [];
  const nullable = variants.some((variant) => variant.type === "null");
  const value = variants.find((variant) => variant.type !== "null") ?? own;
  return {
    name,
    title: typeof own.title === "string" ? own.title : name,
    kind: kindOf(value),
    nullable,
    default: own.default,
    minimum: numberAt(value, "minimum"),
    maximum: numberAt(value, "maximum"),
    exclusiveMinimum: numberAt(value, "exclusiveMinimum"),
    exclusiveMaximum: numberAt(value, "exclusiveMaximum"),
    maxLength: numberAt(value, "maxLength"),
    options: Array.isArray(value.enum) ? (value.enum as string[]) : [],
  };
}

/**
 * Describes every property of a params schema, in declaration order.
 * @param schema - The block's `params_schema`.
 * @returns One field per property; none for a schema without properties.
 */
export function readFields(schema: Record<string, unknown>): SchemaField[] {
  const properties = schema.properties;
  if (!isNode(properties)) {
    return [];
  }
  return Object.entries(properties).flatMap(([name, node]) => (isNode(node) ? [readField(name, node, schema)] : []));
}

/**
 * Checks a number against the bounds of its field.
 * @param field - The field.
 * @param value - The number.
 * @returns `integer` or `range` when it is not allowed, else null.
 */
export function numberProblem(field: SchemaField, value: number): "integer" | "range" | null {
  if (field.kind === "integer" && !Number.isInteger(value)) {
    return "integer";
  }
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = field;
  const low = minimum !== undefined && value < minimum;
  const high = maximum !== undefined && value > maximum;
  const lowEx = exclusiveMinimum !== undefined && value <= exclusiveMinimum;
  const highEx = exclusiveMaximum !== undefined && value >= exclusiveMaximum;
  return low || high || lowEx || highEx ? "range" : null;
}

/**
 * Writes the bounds of a field with comparison signs, the same in every language ("≥ 0, ≤ 1").
 * @param field - The field.
 * @returns The bounds, empty when the field has none.
 */
export function boundsText(field: SchemaField): string {
  const parts: [string, number | undefined][] = [
    ["≥", field.minimum],
    [">", field.exclusiveMinimum],
    ["≤", field.maximum],
    ["<", field.exclusiveMaximum],
  ];
  return parts.flatMap(([sign, bound]) => (bound === undefined ? [] : [`${sign} ${bound}`])).join(", ");
}
