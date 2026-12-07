import {
  SegmentedControl,
  type SegmentedControlItem,
} from "@hashintel/ds-components";

import type { ExpressionDialect } from "@hashintel/petrinaut-core";

const dialects: SegmentedControlItem<ExpressionDialect>[] = [
  { value: "formula", label: "Formula" },
  { value: "fluent", label: "Fluent" },
];

/** The switch above an expression field: the style the text is written in. */
export const ExpressionFieldSwitches: React.FC<{
  dialect: ExpressionDialect;
  onDialectChange: (dialect: ExpressionDialect) => void;
  disabled?: boolean;
}> = ({ dialect, onDialectChange, disabled = false }) => (
  <SegmentedControl
    aria-label="Write the expression as"
    size="xxs"
    value={dialect}
    items={dialects}
    disabled={disabled}
    onChange={onDialectChange}
  />
);
