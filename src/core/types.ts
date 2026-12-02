export type Shop = {
  id: string;
  name: string;
  platform: "etsy" | "ebay";
  assets: Record<string, string>; // name -> URL or data URL; always includes "logo"
  orders: Order[];
  defaultOrderId: string;
};

export type Order = {
  id: string;
  label: string;
  number: string;
  date: string;
  buyer: string;
  isGift: boolean;
  giftMessage: string; // "" when absent
  shippingAddress: {
    name: string;
    line1: string;
    line2: string;
    city: string;
    region: string;
    postalCode: string;
    country: string;
  };
  subtotal: number;
  shipping: number;
  discount: number;
  tax: number;
  total: number;
  currency: string;
  subtotalFormatted: string;
  shippingFormatted: string;
  discountFormatted: string;
  taxFormatted: string;
  totalFormatted: string;
  lineItems: LineItem[];
};

export type LineItem = {
  title: string;
  sku: string;
  quantity: number;
  options: Record<string, string>; // every item has the same option keys
  unitPrice: number;
  unitPriceFormatted: string;
  lineTotal: number;
  lineTotalFormatted: string;
  personalization: string; // "" when absent
};

export type Template = {
  id: string;
  name: string;
  builtIn: boolean;
  paper: "letter" | "4x6";
  source: string;
};
