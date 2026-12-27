/**
 * Reads the params JSON Schema of a block (pydantic's, from `GET /api/v1/blocks`) into one plain description per
 * parameter (screen spec §6.1.1): type, bounds, default, nullability and enum values. The schema stays the source of
 * truth; no form hard-codes a bound. The one reader of the workflow inspector and of the fallback block form; an enum
 * with a value that is not a string is read as `unknown`.
 */

/** The shape of a parameter, which picks its widget. */
export type ParamKind = "boolean" | "integer" | "number" | "enum" | "string" | "array" | "object" | "unknown";

/** One parameter of a block, as its schema describes it. */
export interface ParamSchema {
  name: string;
  /** The schema's generated English title ("Iou Threshold"): the label of a parameter this frontend does not know. */
  title: string;
  kind: ParamKind;
  /** Whether `null` is allowed (`anyOf [number, null]`): an empty field means "no limit". */
  nullable: boolean;
  /** The default value; undefined when the schema has none. */
  default: unknown;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  maxLength?: number;
  /** The allowed values of an enum (empty for other kinds). */
  options: string[];
}

/** A JSON Schema node. */
type SchemaNode = Record<string, unknown>;

/**
 * Tells whether a value is a JSON object.
 * @param value - Any value.
 * @returns True for a non-null, non-array object.
 */
function isObject(value: unknown): value is SchemaNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Follows a local `$ref` (`#/$defs/Name`) and merges the referring node's own keys (its default) over it.
 * @param node - The node.
 * @param root - The whole schema.
 * @returns The resolved node.
 */
function resolve(node: SchemaNode, root: SchemaNode): SchemaNode {
  const ref = node.$ref;
  if (typeof ref !== "string" || !ref.startsWith("#/")) {
    return node;
  }
  const target = ref
    .slice(2)
    .split("/")
    .reduce<unknown>((current, part) => (isObject(current) ? current[part] : undefined), root);
  const rest = Object.fromEntries(Object.entries(node).filter(([key]) => key !== "$ref"));
  return isObject(target) ? { ...target, ...rest } : rest;
}

/**
 * Picks the kind of a resolved node.
 * @param node - The node.
 * @returns Its kind.
 */
function kindOf(node: SchemaNode): ParamKind {
  if (Array.isArray(node.enum) && node.enum.every((option) => typeof option === "string")) {
    return "enum";
  }
  const kinds: readonly ParamKind[] = ["boolean", "integer", "number", "string", "array", "object"];
  return kinds.find((kind) => node.type === kind) ?? "unknown";
}

/**
 * Reads a number keyword.
 * @param node - The node.
 * @param key - The keyword.
 * @returns The number, or undefined.
 */
function numberAt(node: SchemaNode, key: string): number | undefined {
  const value = node[key];
  return typeof value === "number" ? value : undefined;
}

/**
 * Describes one parameter.
 * @param name - The parameter name.
 * @param raw - Its schema node.
 * @param root - The whole schema (for `$ref`).
 * @returns The description.
 */
export function readParam(name: string, raw: SchemaNode, root: SchemaNode): ParamSchema {
  const own = resolve(raw, root);
  const variants = Array.isArray(own.anyOf) ? own.anyOf.filter(isObject).map((variant) => resolve(variant, root)) : [];
  const nullable = variants.some((variant) => variant.type === "null");
  const value = variants.find((variant) => variant.type !== "null") ?? own;
  const options = kindOf(value) === "enum" ? (value.enum as string[]) : [];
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
    options,
  };
}

/**
 * Describes every parameter of a block, in the schema's declaration order.
 * @param schema - The block's `params_schema`.
 * @returns One description per property; none for a schema without properties.
 */
export function readParams(schema: Record<string, unknown>): ParamSchema[] {
  const properties = schema.properties;
  if (!isObject(properties)) {
    return [];
  }
  return Object.entries(properties).flatMap(([name, node]) => (isObject(node) ? [readParam(name, node, schema)] : []));
}
