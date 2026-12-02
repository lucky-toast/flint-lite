import type { LineItem, Shop } from "../types";

function svgDataUrl(svg: string): string {
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

const logo = svgDataUrl(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>" +
    "<circle cx='50' cy='50' r='46' fill='#7c4a2d'/>" +
    "<circle cx='50' cy='50' r='40' fill='none' stroke='#f5e6d3' stroke-width='2'/>" +
    "<text x='50' y='63' font-family='Georgia,serif' font-size='38' fill='#f5e6d3' " +
    "text-anchor='middle'>A</text></svg>",
);

function item(
  title: string,
  sku: string,
  quantity: number,
  options: Record<string, string>,
  unitPrice: number,
  personalization = "",
): LineItem {
  const lineTotal = unitPrice * quantity;
  return {
    title,
    sku,
    quantity,
    options,
    unitPrice,
    unitPriceFormatted: `$${unitPrice.toFixed(2)}`,
    lineTotal,
    lineTotalFormatted: `$${lineTotal.toFixed(2)}`,
    personalization,
  };
}

export const shop: Shop = {
  id: "aurora-maple-works",
  name: "Aurora Maple Works",
  platform: "etsy",
  assets: { logo },
  defaultOrderId: "order-typical",
  orders: [
    {
      id: "order-typical",
      label: "Typical order",
      number: "10234",
      date: "2026-11-28",
      buyer: "Emma Wilson",
      isGift: false,
      giftMessage: "",
      shippingAddress: {
        name: "Emma Wilson",
        line1: "421 Willow Creek Rd",
        line2: "",
        city: "Burlington",
        region: "VT",
        postalCode: "05401",
        country: "United States",
      },
      subtotal: 78.0,
      shipping: 6.5,
      discount: 0,
      tax: 6.24,
      total: 90.74,
      currency: "USD",
      subtotalFormatted: "$78.00",
      shippingFormatted: "$6.50",
      discountFormatted: "$0.00",
      taxFormatted: "$6.24",
      totalFormatted: "$90.74",
      lineItems: [
        item("Handmade Ceramic Mug", "MUG-001", 2, { Size: "12oz", Color: "Glazed Blue" }, 18.0),
        item("Linen Apron", "APR-014", 1, { Size: "One Size", Color: "Natural" }, 42.0),
      ],
    },
    {
      id: "order-gift",
      label: "Gift order",
      number: "10235",
      date: "2026-11-29",
      buyer: "Daniel Chen",
      isGift: true,
      giftMessage: "Happy birthday! Love, Aunt Rosa",
      shippingAddress: {
        name: "Lily Parker",
        line1: "88 Market Street",
        line2: "",
        city: "Austin",
        region: "TX",
        postalCode: "73301",
        country: "United States",
      },
      subtotal: 70.0,
      shipping: 5.0,
      discount: 0,
      tax: 5.6,
      total: 80.6,
      currency: "USD",
      subtotalFormatted: "$70.00",
      shippingFormatted: "$5.00",
      discountFormatted: "$0.00",
      taxFormatted: "$5.60",
      totalFormatted: "$80.60",
      lineItems: [
        item(
          "Personalized Wooden Cutting Board",
          "BRD-220",
          1,
          { Size: "Large", Color: "Walnut" },
          56.0,
          "The Best Grandma Ever",
        ),
        item("Beeswax Food Wraps (Set of 3)", "WRP-003", 1, { Size: "Set of 3", Color: "Mixed Prints" }, 14.0),
      ],
    },
    {
      id: "order-large",
      label: "Large order",
      number: "10236",
      date: "2026-11-30",
      buyer: "Marcus Rivera",
      isGift: false,
      giftMessage: "",
      shippingAddress: {
        name: "Marcus Rivera",
        line1: "1200 Foothill Blvd",
        line2: "Suite 212",
        city: "Pasadena",
        region: "CA",
        postalCode: "91107",
        country: "United States",
      },
      subtotal: 236.0,
      shipping: 12.0,
      discount: 20.0,
      tax: 17.28,
      total: 245.28,
      currency: "USD",
      subtotalFormatted: "$236.00",
      shippingFormatted: "$12.00",
      discountFormatted: "$20.00",
      taxFormatted: "$17.28",
      totalFormatted: "$245.28",
      lineItems: [
        item("Hand-Carved Wooden Serving Bowl", "BWL-110", 1, { Size: "Medium", Color: "Oak" }, 68.0),
        item("Waffle-Weave Kitchen Towels (Set of 4)", "TWL-050", 2, { Size: "Set of 4", Color: "Sage" }, 34.0),
        item("Pre-Seasoned Cast Iron Skillet", "SKL-009", 1, { Size: "10 inch", Color: "Matte Black" }, 54.0),
        item("Sourdough Starter Kit", "KIT-770", 1, { Size: "Starter Kit", Color: "Classic" }, 46.0),
      ],
    },
  ],
};
