import type { Template } from "../types";

export const classicSource = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Packing Slip {{ order.number }}</title>
<style>
@page { size: 8.5in 11in; margin: 0.5in; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Georgia, "Times New Roman", serif; color: #1c1c1c; background: #ffffff; }
.page { width: 8.5in; height: 11in; padding: 0.55in 0.65in; margin: 0 auto; }
header { display: flex; align-items: center; gap: 14px; border-bottom: 3px solid #7c4a2d; padding-bottom: 14px; }
.logo { width: 64px; height: 64px; flex: 0 0 auto; }
.logo img { width: 100%; height: 100%; display: block; }
.shop-name { font-size: 26px; font-weight: bold; color: #7c4a2d; margin: 0; }
.shop-platform { margin: 2px 0 0; font-size: 12px; color: #6b6b6b; }
.meta { display: flex; justify-content: space-between; margin: 18px 0 8px; font-size: 14px; }
.meta .order-number { font-size: 20px; font-weight: bold; }
.meta .date { color: #555; }
h2 { font-size: 13px; letter-spacing: 1.5px; text-transform: uppercase; color: #7c4a2d; margin: 22px 0 6px; }
.address { font-size: 14px; line-height: 1.5; }
.gift-box { border: 1px dashed #a66a3f; background: #fbf5ec; padding: 12px 16px; margin: 18px 0 0; font-size: 14px; }
.gift-box .gift-label { font-weight: bold; color: #7c4a2d; display: block; margin-bottom: 4px; }
table.items { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13.5px; }
table.items th { text-align: left; border-bottom: 2px solid #7c4a2d; padding: 8px 6px; font-size: 11.5px; letter-spacing: 0.8px; text-transform: uppercase; color: #7c4a2d; }
table.items td { border-bottom: 1px solid #e3d9cc; padding: 9px 6px; vertical-align: top; }
.num { text-align: right; }
.title { font-weight: bold; }
.options { color: #555; font-size: 12px; margin-top: 3px; }
.sku { color: #999; font-size: 11px; margin-top: 2px; }
.personalization { color: #7c4a2d; font-size: 12.5px; font-style: italic; margin-top: 3px; }
table.totals { width: 300px; margin: 20px 0 0 auto; border-collapse: collapse; font-size: 14px; }
table.totals td { padding: 5px 6px; }
table.totals td.label { text-align: left; color: #555; }
table.totals td.value { text-align: right; }
table.totals tr.grand td { border-top: 2px solid #7c4a2d; font-weight: bold; font-size: 16px; color: #7c4a2d; }
.thank-you { margin-top: 30px; font-size: 15px; font-style: italic; color: #7c4a2d; }
</style>
</head>
<body>
<div class="page">
<header>
<div class="logo"><img src="{{ assets.logo }}" alt="Logo"></div>
<div>
<p class="shop-name">{{ shop.name }}</p>
<p class="shop-platform">via {{ shop.platform }}</p>
</div>
</header>
<div class="meta">
<span class="order-number">Order #{{ order.number }}</span>
<span class="date">{{ order.date }}</span>
</div>
<h2>Ship To</h2>
<div class="address">
<div>{{ order.shippingAddress.name }}</div>
<div>{{ order.shippingAddress.line1 }}</div>
{% if order.shippingAddress.line2 != "" %}<div>{{ order.shippingAddress.line2 }}</div>{% endif %}
<div>{{ order.shippingAddress.city }}, {{ order.shippingAddress.region }} {{ order.shippingAddress.postalCode }}</div>
<div>{{ order.shippingAddress.country }}</div>
</div>
{% if order.isGift %}<div class="gift-box"><span class="gift-label">Gift message</span>{{ order.giftMessage }}</div>{% endif %}
<table class="items">
<thead><tr><th>Item</th><th>Qty</th><th class="num">Unit Price</th><th class="num">Total</th></tr></thead>
<tbody>
{% for item in order.lineItems %}<tr>
<td>
<div class="title">{{ item.title }}</div>
<div class="options">{% for pair in item.options %}{{ pair[0] }}: {{ pair[1] }}{% unless forloop.last %}, {% endunless %}{% endfor %}</div>
<div class="sku">SKU {{ item.sku }}</div>
{% if item.personalization != "" %}<div class="personalization">Personalization: {{ item.personalization }}</div>{% endif %}
</td>
<td>{{ item.quantity }}</td>
<td class="num">{{ item.unitPriceFormatted }}</td>
<td class="num">{{ item.lineTotalFormatted }}</td>
</tr>{% endfor %}
</tbody>
</table>
<table class="totals">
<tr><td class="label">Subtotal</td><td class="value">{{ order.subtotalFormatted }}</td></tr>
<tr><td class="label">Shipping</td><td class="value">{{ order.shippingFormatted }}</td></tr>
{% if order.discount > 0 %}<tr><td class="label">Discount</td><td class="value">-{{ order.discountFormatted }}</td></tr>{% endif %}
<tr><td class="label">Tax</td><td class="value">{{ order.taxFormatted }}</td></tr>
<tr class="grand"><td class="label">Total</td><td class="value">{{ order.totalFormatted }}</td></tr>
</table>
<p class="thank-you">Thank you for your order, {{ order.buyer }}! We hope you enjoy your handmade items.</p>
</div>
</body>
</html>`;

export const label46Source = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Label {{ order.number }}</title>
<style>
@page { size: 4in 6in; margin: 0.25in; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000000; background: #ffffff; }
.page { width: 4in; height: 6in; padding: 0.2in 0.25in; margin: 0 auto; overflow: hidden; }
.shop { font-size: 11px; letter-spacing: 2px; text-transform: uppercase; text-align: center; }
.order-number { font-size: 44px; font-weight: bold; text-align: center; margin: 8px 0 2px; }
.order-caption { text-align: center; font-size: 10px; letter-spacing: 3px; text-transform: uppercase; }
.date { text-align: center; font-size: 12px; margin-top: 2px; }
h2 { font-size: 11px; letter-spacing: 2px; text-transform: uppercase; margin: 14px 0 4px; border-bottom: 1px solid #000000; padding-bottom: 2px; }
.address { font-size: 13px; line-height: 1.45; }
.address .name { font-weight: bold; font-size: 15px; }
.gift-box { border: 2px solid #000000; padding: 8px 10px; margin-top: 12px; font-size: 12.5px; }
.gift-box .gift-label { font-weight: bold; display: block; margin-bottom: 3px; }
.items { list-style: none; margin: 8px 0 0; padding: 0; }
.items li { border-bottom: 1px solid #000000; padding: 7px 0; font-size: 13px; }
.items .qty { font-weight: bold; }
.items .options { font-size: 11px; margin-top: 2px; }
.items .personalization { font-size: 11.5px; font-style: italic; margin-top: 2px; }
.footer { margin-top: 14px; text-align: center; font-size: 11px; font-weight: bold; letter-spacing: 1px; }
</style>
</head>
<body>
<div class="page">
<div class="shop">{{ shop.name }}</div>
<div class="order-number">#{{ order.number }}</div>
<div class="order-caption">Order</div>
<div class="date">{{ order.date }}</div>
<h2>Ship To</h2>
<div class="address">
<div class="name">{{ order.shippingAddress.name }}</div>
<div>{{ order.shippingAddress.line1 }}</div>
{% if order.shippingAddress.line2 != "" %}<div>{{ order.shippingAddress.line2 }}</div>{% endif %}
<div>{{ order.shippingAddress.city }}, {{ order.shippingAddress.region }} {{ order.shippingAddress.postalCode }}</div>
<div>{{ order.shippingAddress.country }}</div>
</div>
{% if order.isGift %}<div class="gift-box"><span class="gift-label">Gift message</span>{{ order.giftMessage }}</div>{% endif %}
<h2>Contents</h2>
<ul class="items">
{% for item in order.lineItems %}<li>
<span class="qty">{{ item.quantity }}x</span> {{ item.title }}
<div class="options">{% for pair in item.options %}{{ pair[0] }}: {{ pair[1] }}{% unless forloop.last %}, {% endunless %}{% endfor %}</div>
{% if item.personalization != "" %}<div class="personalization">Personalization: {{ item.personalization }}</div>{% endif %}
</li>{% endfor %}
</ul>
<div class="footer">THANK YOU</div>
</div>
</body>
</html>`;

export const templates: Template[] = [
  { id: "classic", name: "Classic", builtIn: true, paper: "letter", source: classicSource },
  { id: "label-4x6", name: "4x6", builtIn: true, paper: "4x6", source: label46Source },
];
