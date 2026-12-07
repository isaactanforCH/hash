import { writeName, type BinaryOperator, type ExpressionNode } from "./syntax";

/** The operators a text writes otherwise than the tree names them. */
const spellings: Partial<Record<BinaryOperator, string>> = {
  and: "AND",
  or: "OR",
};

/**
 * An expression on one line: one space around an operator, one after a
 * comma, and functions and the words AND, OR, NOT, TRUE, FALSE in capitals.
 * Parentheses and the order of the text stay as written. The tree must hold
 * no `missing` node.
 */
const formatInline = (tree: ExpressionNode): string => {
  switch (tree.kind) {
    case "number":
      // A number too large for a double reads as Infinity, which is no number in the text.
      return Number.isFinite(tree.value) ? String(tree.value) : "1e999";
    case "boolean":
      return String(tree.value).toUpperCase();
    case "reference":
      return writeName(tree.name);
    case "group":
      return `(${formatInline(tree.inner)})`;
    case "path":
      return `.${tree.attribute}`;
    case "access":
      return `${formatInline(tree.target)}.${tree.attribute}`;
    case "let":
      return `let ${tree.name} = ${formatInline(tree.value)} in ${formatInline(tree.body)}`;
    case "unary":
      return tree.operator === "-"
        ? `-${formatInline(tree.operand)}`
        : `NOT ${formatInline(tree.operand)}`;
    case "binary":
      return `${formatInline(tree.left)} ${spellings[tree.operator] ?? tree.operator} ${formatInline(tree.right)}`;
    case "call":
      return `${tree.callee}(${tree.args.map(formatInline).join(", ")})`;
    case "missing":
      throw new Error("An expression with a missing operand has no format");
  }
};

/**
 * An expression as the editor leaves it. Each `let` it opens with takes a
 * line of its own, and the expression that uses them the last one.
 */
export const formatExpression = (tree: ExpressionNode): string =>
  tree.kind === "let"
    ? `let ${tree.name} = ${formatInline(tree.value)} in\n${formatExpression(tree.body)}`
    : formatInline(tree);
