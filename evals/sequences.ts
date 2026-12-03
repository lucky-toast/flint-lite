// Edit sequences. <OPTION>/<OTHER> are resolved from the shop's real option
// names (the option with the most distinct values across the 3 orders wins,
// ties break alphabetically). `adjustments` lists every wording change made
// because the request as written did not fit the templates or was not
// self-contained (each step is a fresh conversation); it is also printed in
// evals/README.md.
import type { Shop } from "../src/core/types";

export type Difficulty = "Easy" | "Medium" | "Medium-hard" | "Hard";

export type StepDef = {
  text: string; // resolved wording actually sent
  difficulty: Difficulty;
  check: string; // check id in checks.ts
  template: string; // raw wording, for reporting
};

export type SequenceDef = {
  id: string;
  templateId: string;
  steps: StepDef[];
};

export type Adjustment = {
  sequence: string;
  step: number;
  before: string;
  after: string;
  reason: string;
};

export function resolveOptions(shop: Shop): { option: string; other: string } {
  const counts = new Map<string, Set<string>>();
  for (const order of shop.orders) {
    for (const item of order.lineItems) {
      for (const [name, value] of Object.entries(item.options)) {
        if (!counts.has(name)) counts.set(name, new Set());
        counts.get(name)!.add(value);
      }
    }
  }
  const ranked = [...counts.entries()]
    .map(([name, values]) => ({ name, count: values.size }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const option = ranked[0]?.name ?? "Color";
  const other = ranked[1]?.name ?? "Size";
  return { option, other };
}

function fill(
  template: string,
  option: string,
  other: string,
): string {
  return template
    .replaceAll("<OPTION>", option)
    .replaceAll("<OTHER>", other);
}

export function getSequences(shop: Shop): {
  sequences: SequenceDef[];
  adjustments: Adjustment[];
} {
  const { option, other } = resolveOptions(shop);
  const adjustments: Adjustment[] = [
    {
      sequence: "P3-columns",
      step: 1,
      before: "Remove the SKU column.",
      after: "Remove the 'THANK YOU' footer at the bottom.",
      reason:
        "The 4x6 template is a list with no SKU display and no columns, so there is no SKU column to remove; removing the THANK YOU footer is a real Easy change that does not touch the item options (the earlier 'Remove the Size option' wording made step 2 a no-op).",
    },
    {
      sequence: "C1-gift",
      step: 3,
      before: "On gift orders, hide the SKU column.",
      after:
        "On gift orders, hide the SKU line under each item name.",
      reason:
        "Classic shows SKU as a line under the item name, not as a column.",
    },
    {
      sequence: "C4-columns",
      step: 2,
      before: "Remove the SKU column.",
      after: "Remove the SKU line under each item name.",
      reason:
        "Classic shows SKU as a line under the item name, not as a column.",
    },
    {
      sequence: "C1-gift",
      step: 2,
      before: "On gift orders, show the gift message in a bordered box below the items table.",
      after:
        "On gift orders, show the gift message in a bordered box below the items table.",
      reason:
        "Kept verbatim: the Classic gift box already exists but sits above the items table, so moving it below is still a real change.",
    },
    {
      sequence: "P2-sorting",
      step: 2,
      before:
        "When two items have the same quantity, sort them by SKU, A to Z.",
      after:
        "Sort the items by quantity, highest first, and when two items have the same quantity, sort them by SKU, A to Z.",
      reason:
        "Self-contained: each step is a fresh conversation, so the by-quantity sort from step 1 is restated instead of assumed.",
    },
    {
      sequence: "C2-rules",
      step: 2,
      before: "Change that rule to orders with a subtotal over $100.",
      after:
        "Change the 'Free mini gift included' row so it shows on orders with a subtotal over $100 instead of over $200.",
      reason:
        "Self-contained: each step is a fresh conversation, so 'that rule' (step 1's request, which Flint cannot see) is replaced by naming the row and both thresholds. Note: order subtotals are $78, $70, $236, so both $200 and $100 isolate the same order; the check verifies the over-$100 rule as written.",
    },
    {
      sequence: "C2-rules",
      step: 3,
      before: "Make that row bold.",
      after: "Make the 'Free mini gift included' row bold.",
      reason:
        "Self-contained: each step is a fresh conversation, so 'that row' (added in step 1, which Flint cannot see) is named explicitly.",
    },
  ];

  const raw: Record<
    string,
    { templateId: string; steps: { text: string; difficulty: Difficulty; check: string }[] }
  > = {
    "P1-demo": {
      templateId: "label-4x6",
      steps: [
        {
          text: "Sort items by SKU so they match my shelves.",
          difficulty: "Medium",
          check: "sort-sku",
        },
        {
          text:
            "Show a separate items table for each <OPTION>, with the <OPTION> name as a heading.",
          difficulty: "Hard",
          check: "group-by-option",
        },
      ],
    },
    "P2-sorting": {
      templateId: "label-4x6",
      steps: [
        {
          text: "Sort the items by quantity, highest first.",
          difficulty: "Medium",
          check: "sort-qty-desc",
        },
        {
          text:
            "Sort the items by quantity, highest first, and when two items have the same quantity, sort them by SKU, A to Z.",
          difficulty: "Medium-hard",
          check: "sort-qty-sku",
        },
        {
          text: "Make each item's name bold.",
          difficulty: "Easy",
          check: "titles-bold",
        },
      ],
    },
    "P3-columns": {
      templateId: "label-4x6",
      steps: [
        {
          text: "Remove the 'THANK YOU' footer at the bottom.",
          difficulty: "Easy",
          check: "footer-absent",
        },
        {
          text:
            "Under each item name, show only the <OPTION> option, not the <OTHER>.",
          difficulty: "Easy",
          check: "option-only",
        },
        {
          text: "Make the order number 48px.",
          difficulty: "Easy",
          check: "order-number-48",
        },
      ],
    },
    "P4-grouping": {
      templateId: "label-4x6",
      steps: [
        {
          text:
            "Show a separate items table for each <OPTION>, with the <OPTION> name as a heading above it.",
          difficulty: "Hard",
          check: "group-by-option",
        },
        {
          text:
            "Sort the <OPTION> tables in reverse alphabetical order by <OPTION> name, Z to A.",
          difficulty: "Hard",
          check: "group-z-to-a",
        },
        {
          text:
            "Under each <OPTION> table, add a line 'Pieces: N' with the sum of quantities in that table.",
          difficulty: "Hard",
          check: "group-pieces",
        },
      ],
    },
    "C1-gift": {
      templateId: "classic",
      steps: [
        {
          text:
            "On gift orders, hide every price and the totals section. Keep them on all other orders.",
          difficulty: "Medium-hard",
          check: "gift-hide-prices",
        },
        {
          text:
            "On gift orders, show the gift message in a bordered box below the items table.",
          difficulty: "Medium-hard",
          check: "gift-box-below",
        },
        {
          text: "On gift orders, hide the SKU line under each item name.",
          difficulty: "Easy",
          check: "gift-hide-sku",
        },
      ],
    },
    "C2-rules": {
      templateId: "classic",
      steps: [
        {
          text:
            "When the order subtotal is over $200, add a last row to the items table that says 'Free mini gift included'.",
          difficulty: "Medium-hard",
          check: "free-row-200",
        },
        {
          text:
            "Change the 'Free mini gift included' row so it shows on orders with a subtotal over $100 instead of over $200.",
          difficulty: "Medium-hard",
          check: "free-row-100",
        },
        {
          text: "Make the 'Free mini gift included' row bold.",
          difficulty: "Easy",
          check: "free-row-bold",
        },
      ],
    },
    "C3-header": {
      templateId: "classic",
      steps: [
        {
          text: "Make the logo 120px tall.",
          difficulty: "Easy",
          check: "logo-120",
        },
        {
          text:
            "Add an eco-friendly badge image to the right of the logo, 60px tall.",
          difficulty: "Medium",
          check: "badge-placeholder",
        },
        {
          text:
            "At the very bottom of the slip, add the text 'Thank you for supporting a small business!'",
          difficulty: "Easy",
          check: "thank-you-bottom",
        },
      ],
    },
    "C4-columns": {
      templateId: "classic",
      steps: [
        {
          text:
            "Show <OPTION> and <OTHER> as their own columns right after the Item column, and remove the options line under the item name.",
          difficulty: "Medium",
          check: "option-columns",
        },
        {
          text: "Remove the SKU line under each item name.",
          difficulty: "Easy",
          check: "sku-absent",
        },
        {
          text: "Rename the 'Qty' column header to 'Quantity'.",
          difficulty: "Easy",
          check: "qty-renamed",
        },
      ],
    },
  };

  const sequences: SequenceDef[] = Object.entries(raw).map(([id, def]) => ({
    id,
    templateId: def.templateId,
    steps: def.steps.map((s) => ({
      text: fill(s.text, option, other),
      difficulty: s.difficulty,
      check: s.check,
      template: s.text,
    })),
  }));

  return { sequences, adjustments };
}
