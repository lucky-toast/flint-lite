# Eval summary

Mode: all, runs: edits=44, builds=50, junk=4, concurrency=6, spend cap=$1.5.

**Live runs against Muse Ember: 1381 calls, $0.7877 in total** (cost per 1,000 calls: $0.5704).

Tokens: input 4,978,896 (cached 85.8%), output 1,400,078 (reasoning billed as output).

## Plain-English edits

| Sequence | Edits | Passed | 1st try | 2nd try | 3rd try | Not passed | Calls | Cost | Median time |
|---|---|---|---|---|---|---|---|---|---|
| P1-demo | 88 | 54 | 33 | 21 | 0 | 34 | 143 | $0.0915 | 6.3s |
| P2-sorting | 132 | 132 | 104 | 26 | 2 | 0 | 162 | $0.0457 | 3.4s |
| P3-columns | 132 | 132 | 132 | 0 | 0 | 0 | 132 | $0.0256 | 1.9s |
| P4-grouping | 132 | 132 | 131 | 1 | 0 | 0 | 133 | $0.0869 | 4.5s |
| C1-gift | 132 | 132 | 132 | 0 | 0 | 0 | 132 | $0.0443 | 2.8s |
| C2-rules | 132 | 132 | 132 | 0 | 0 | 0 | 132 | $0.0234 | 1.9s |
| C3-header | 132 | 132 | 132 | 0 | 0 | 0 | 132 | $0.0369 | 2.4s |
| C4-columns | 132 | 125 | 123 | 2 | 0 | 7 | 141 | $0.0346 | 1.9s |

Edit calls: 1107 (80.2% of all calls), $0.3890 in total.

## Layout

| Steps checked | Layout failures |
|---|---|
| 1012 | 0 |

## Slips built from a reference

| Reference | Paper | Passed | 1st call | 2nd/3rd call | Layout OK before | Layout OK after | Calls | Cost | Visual edited | Visual kept |
|---|---|---|---|---|---|---|---|---|---|---|
| design.png | letter | 50/50 | 40 | 10 | 49/50 | 24/50 | 112 | $0.2069 | 50 | 0 |
| sketch.jpg | 4x6 | 50/50 | 49 | 1 | 12/50 | 32/50 | 102 | $0.1839 | 49 | 0 |

## Junk turned away

| Category | File | Passed | Calls | Cost |
|---|---|---|---|---|
| bad-blank | bad-blank-black.png | 4/4 | 4 | $0.0005 |
| bad-blank | bad-blank-color.png | 4/4 | 4 | $0.0004 |
| bad-blank | bad-blank-gradient.png | 4/4 | 4 | $0.0004 |
| bad-blank | bad-blank-noise.png | 4/4 | 4 | $0.0004 |
| bad-blank | bad-blank-paper.png | 4/4 | 4 | $0.0004 |
| bad-blank | bad-blank-solid.png | 4/4 | 4 | $0.0004 |
| bad-blank | bad-blank-texture.png | 4/4 | 4 | $0.0004 |
| bad-blank | bad-blank-white.png | 4/4 | 4 | $0.0004 |
| bad-other | bad-blurry.png | 2/4 | 4 | $0.0022 |
| bad-photo | bad-photo-1.JPG | 4/4 | 4 | $0.0004 |
| bad-photo | bad-photo-2.JPG | 4/4 | 4 | $0.0004 |
| bad-photo | bad-photo.jpg | 4/4 | 4 | $0.0004 |
| bad-screenshot | bad-screenshot-1.JPG | 4/4 | 4 | $0.0004 |
| bad-screenshot | bad-screenshot-2.JPG | 4/4 | 4 | $0.0004 |
| bad-other | bad-website.JPG | 4/4 | 4 | $0.0005 |

## By difficulty

| Difficulty | Steps | Passed |
|---|---|---|
| Easy | 440 | 440 |
| Medium | 176 | 169 |
| Medium-hard | 220 | 220 |
| Hard | 176 | 142 |

## Try again

| Sequence | Step | Passed |
|---|---|---|
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| P1-demo | 2 | yes |
| C4-columns | 1 | no |
| C4-columns | 1 | no |
| C4-columns | 1 | yes |
| P1-demo | 2 | yes |
| C4-columns | 1 | yes |
| C4-columns | 1 | yes |
| C4-columns | 1 | yes |
| C4-columns | 1 | yes |
| P1-demo | 2 | yes |

## Failures

- P1-demo step 2 (run 2): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 4): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 5): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 6): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 3): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 7): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 9): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 10): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 12): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 8): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 11): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 13): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 15): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 17): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 16): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 20): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 19): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 22): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 21): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 24): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 23): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 25): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 26): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 27): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 28): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 32): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 29): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 33): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 35): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 38): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 41): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 44): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 42): template — breaks step 1 (Typical order: item order is not by SKU)
- P1-demo step 2 (run 43): template — breaks step 1 (Typical order: item order is not by SKU)
- C4-columns step 1 (run 5): template — Typical order: Color/Size are not right after Item
- C4-columns step 1 (run 12): template — Typical order: Color/Size are not right after Item
- C4-columns step 1 (run 17): template — Typical order: Color/Size are not right after Item
- C4-columns step 1 (run 21): template — Typical order: Color/Size are not right after Item
- C4-columns step 1 (run 26): template — Typical order: Color/Size are not right after Item
- C4-columns step 1 (run 33): template — Typical order: Color/Size are not right after Item
- C4-columns step 1 (run 38): template — Typical order: Color/Size are not right after Item
- design.png (run 4): template — Built your Letter packing slip with maroon logo/Linktr.ee header, promo lines, Ship To/order info and the striped items table with totals pinned at the bottom.  Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 846px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 846px > page 816px); pages=1; Large order: content wid
- design.png (run 5): template — Built it to match your reference 📦 QR code shown as a placeholder image and the Finish column shows the item options. Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 852px > page 816px); sticks out past page edge: div.promo-right "Free shipping & tracking on orders $34.9…" [448..852]; small "*Only 
- design.png (run 10): template — Built your Letter packing slip to match the reference, with the red logo/linktree header, promo lines, Ship-To column and striped items table. Your Finish colum Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 818px > page 816px); sticks out past page edge: div.righthead "VISIT OUR LINKTR.EE
https://linktr.ee/sa…" [445..818]; div "VISIT OUR 
- design.png (run 11): template — Built it on Letter with the burgundy logo bars, QR Linktr.ee block, promos, striped table and totals — the Finish column shows the item's first option (e.g. Gla Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 817px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 817px > page 816px); pages=1; Large order: content wid
- design.png (run 12): template — Built your Letter slip with the red logo header, Linktr.ee QR block, promos, Ship To / order info, and the striped Qty–Finish–Item table with totals. The Finish Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 881px > page 816px); sticks out past page edge: div.top-right "VISIT OUR LINKTR.EE
https://linktr.ee/ s…" [440..881]; div.visit "VISI
- design.png (run 14): template — Built your burgundy Letter slip with logo and QR header, promo messages, ship-to/order column, and striped items table with totals pinned at the bottom. The Fin Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 838px > page 816px); sticks out past page edge: div.header-right "VISIT OUR LINKTR.EE
        https://link…" [444..821]; div.qr-text 
- design.png (run 17): template — Built your maroon Letter packing slip with logo, Linktr.ee QR block, promos, striped item table and bottom-right totals. Mapped the Finish column to the item's  Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 848px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 848px > page 816px); pages=1; Large order: content wid
- design.png (run 19): template — Built your Letter slip with the burgundy logo/Linktree header, Ship To and order details on the left, and the striped Qty/Finish/Item/Total table with totals at Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 860px > page 816px); sticks out past page edge: b "Free shipping & tracking on orders $34.9…" [437..860]; pages=1; Gift order: conten
- design.png (run 21): template — Built your Letter packing slip to match the reference, with the maroon header, promo lines and striped item table. I mapped the Finish column to each item's opt Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 911px > page 816px); sticks out past page edge: div.promo-r "Free shipping & tracking on orders $34.9…" [475..837]; div.free "Free sh
- design.png (run 22): template — Built your Letter packing slip to match the reference, with logo, QR placeholder, promo banners, Ship To, order info and striped item table. The Finish column s Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 847px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 847px > page 816px); pages=1; Large order: content wid
- design.png (run 24): template — Built your Letter packing slip to match the reference, with the logo/QR header, Ship To and order details, striped item table, and bottom totals. The Finish col Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 923px > page 816px); sticks out past page edge: div.free "Free shipping & tracking on orders $34.9…" [487..923]; small "*Only applies
- design.png (run 26): template — Built your Letter packing slip to match the reference, with the red logo/QR header, promo lines, striped item table (showing each item's options in the Finish c Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 826px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 826px > page 816px); pages=1; Large order: content wid
- design.png (run 29): template — Built your Letter packing slip to match the reference — maroon logo bars, QR Linktr.ee block, promo lines, Ship To / order details, striped items table with bla Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 893px > page 816px); sticks out past page edge: div.promo-right "Free shipping & tracking on orders $34.9…" [456..893]; div.promo-not
- design.png (run 25): template — Built your Letter packing slip to match the reference, with the maroon logo/QR header, promo lines, Ship To block and striped items table. I mapped the Finish c Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 860px > page 816px); sticks out past page edge: div.promo-right "Free shipping & tracking on orders $34.9…" [424..860]; div.big "Free
- design.png (run 28): template — Built your Letter packing slip to match the reference — maroon header, promo lines, Ship To/order info and the zebra-striped items table with totals. I mapped t Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 878px > page 816px); pages=2; Gift order: content wider than page (scrollWidth 878px > page 816px); pages=2; Large order: content wid
- design.png (run 30): template — Built your Letter slip with the maroon logo header, Linktr.ee QR block, promo lines, Ship To/order info and the grey striped items table with totals. The Finish Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 854px > page 816px); sticks out past page edge: span.big "Free shipping & tracking on orders $34.9…" [466..854]; pages=1; Gift order:
- design.png (run 31): template — Built your Letter packing slip to match the reference — maroon header with QR/link block, promo lines, Ship To/order info, striped item table and totals. The Fi Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 831px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 831px > page 816px); pages=1; Large order: content wid
- design.png (run 35): template — Built your Letter packing slip matching the red-header, striped-table reference ✨ The Finish column shows each item's options, and gift messages appear when pre Layout failed: layout failed: Typical order: content wider than page (scrollWidth 952px > page 816px); sticks out past page edge: div.shipfree "Free shipping & tracking on orders $34.9…" [467..952]; div.big "Free sh
- design.png (run 33): template — Built your Letter packing slip to match the reference with the maroon header, QR/Linktree block, promos, sidebar order details and striped items table. The Fini Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 823px > page 816px); sticks out past page edge: div.promo-right "Free shipping & tracking on orders $34.9…" [446..823]; div.big "Free
- design.png (run 37): template — Built your Letter packing slip to match the reference, with logo, QR section, promo lines, striped item table and totals. I mapped the Finish column to each ite Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 849px > page 816px); sticks out past page edge: div.promo-right "Free shipping & tracking on orders $34.9…" [450..849]; div.big "Free
- design.png (run 40): template — Built your Letter packing slip to match the reference, with logo, QR/Linktree header, promos, ship-to/order info and the striped items table with totals. The Fi Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 1000px > page 816px); sticks out past page edge: div.qr-area "VISIT OUR LINKTR.EE
        https://link…" [434..827]; div.qr-text "VIS
- design.png (run 41): template — Built your Letter packing slip to match the reference — maroon header with logo and QR, promo lines, Ship To / order info on the left, and the striped items tab Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 907px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 907px > page 816px); pages=1; Large order: content wid
- design.png (run 44): template — Built your burgundy-header packing slip with logo, link bars, QR block, promo lines, striped item table and totals. Mapped Finish to each item's first option an Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 847px > page 816px); sticks out past page edge: div.promo-right "Free shipping & tracking on orders $34.9…" [443..847]; span "*Only a
- design.png (run 45): template — Built your Letter packing slip to match the reference, with the logo and QR placeholders at top. The Finish column shows each item's option values, since no sep Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 818px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 818px > page 816px); pages=1; Large order: content wid
- design.png (run 42): template — Built your Letter packing slip with the maroon logo/Linktree header, promos, Ship To and striped item table, plus totals — the QR is a placeholder to fill in, a Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 916px > page 816px); sticks out past page edge: div.linktree "VISIT OUR LINKTR.EE
https://linktr.ee/ s…" [448..834]; div.lt-text "VIS
- design.png (run 47): template — Built your Letter packing slip to match the reference, with logo, QR placeholder, promo banners, ship-to/order details, striped item table and totals. The Finis Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 859px > page 816px); sticks out past page edge: div.promo-right "Free shipping & tracking on orders $34.9…" [455..859]; div.big "Free
- design.png (run 49): template — Built your Letter packing slip to match the reference — maroon header, promo banner, striped item table and totals — with your QR code as a placeholder image an Layout failed after visual check: layout failed: Typical order: content wider than page (scrollWidth 821px > page 816px); pages=1; Gift order: content wider than page (scrollWidth 821px > page 816px); pages=1; Large order: content wid
- sketch.jpg (run 3): template — Built your 4×6 landscape slip with your shop name underlined up top, a Qty / Name / Price Each / Total items table, and your thank-you line with logo along the  Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works

QtyNamePrice EachTot…" [0..576]; div.shop "Aurora Ma
- sketch.jpg (run 2): template — Built your 4×6 landscape slip from the sketch, with the logo and thank-you note up top, the Qty / Name / Price Each / Total table in the middle, and the shop na Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Thank you for shopping!
  
  
    
     …" [0..576]; div.header "Thank you 
- sketch.jpg (run 5): template — Built your 4×6 landscape slip with the underlined shop name up top, the Qty / Name / Price Each / Total table in the middle, and “Thank you for shopping!” with  Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple WorksQtyNamePrice EachTotal…" [0..576]; div.title "Aurora Mapl
- sketch.jpg (run 6): template — Built your 6×4in landscape slip with a bordered Qty/Name/Price Each/Total table, underlined shop name, thank-you line and logo at the bottom. The reference had  Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works

QtyNamePrice EachTot…" [0..576]; div.shop-name "Aurora 
- sketch.jpg (run 10): template — Built your 4×6 landscape slip with the underlined shop name, Qty/Name/Price Each/Total table, thank-you footer and logo at bottom right. The JT Mugs name became Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    
      QtyName…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 9): template — Built your 4×6 landscape slip with a bordered page, underlined shop name at the top, Qty/Name/Price Each/Total table, and thank-you line with logo at the bottom Layout failed: layout failed: Typical order: content wider than page (scrollWidth 584px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    
      
      …" [8..584]; h1.shop-name "Aurora M
- sketch.jpg (run 11): template — Built your 4×6 landscape slip with the underlined shop name, Qty/Name/Price Each/Total table, thank-you footer and logo, plus a small order, date and ship-to li Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  Order #: 10234   Da…" [0..576]; div.title "Aurora Mapl
- sketch.jpg (run 12): template — Built your 4×6 landscape slip with the underlined shop name, Qty/Name/Price Each/Total table, thank-you footer and logo — plus a compact order and ship-to line  Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
    
      Order #102…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 13): template — Built your 4×6 landscape slip with the shop name underlined at the top, a bordered Qty/Name/Price Each/Total table, and your thank-you line with logo at the bot Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works


QtyNamePrice EachTo…" [0..576]; div.shop "Aurora Ma
- sketch.jpg (run 14): template — Built your 4×6 landscape slip from the sketch — underlined shop name up top, Qty/Name/Price Each/Total table, and “Thank you for shopping!” with your logo along Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works
Ship To: Emma Wilson,…" [0..576]; div.header "Aurora 
- sketch.jpg (run 17): template — Built your 4×6 landscape slip with the titled header, Qty/Name/Price Each/Total table, bordered layout, thank-you line and logo — plus compact order, address an Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    Order #10234No…" [0..576]; div.shop-name "Aurora 
- sketch.jpg (run 19): template — Built your 4×6 landscape slip with the underlined shop name, Qty/Name/Price Each/Total table, and a thank-you footer with your logo at bottom right. 🧾 Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    
      
      …" [0..576]; div.header "Aurora Map
- sketch.jpg (run 20): template — Built your 4×6 landscape slip with JT Mugs heading, Qty/Name/Price Each/Total table, thank-you line and logo — plus a small order/address block at the top so it Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works

Order #: 10234   202…" [0..576]; div.header "Aurora 
- sketch.jpg (run 22): template — Built your 4×6 landscape slip with the underlined shop name up top, the Qty/Name/Price Each/Total table, thank-you line at bottom left and logo at bottom right  Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works

Order #10234
Nov 27,…" [0..576]; div.top "Aurora Map
- sketch.jpg (run 24): template — Built your minimal 4×6 landscape slip with the underlined shop name, Qty/Name/Price Each/Total table, thank-you line and logo — the shop name on the sketch is s Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works


QtyNamePrice EachTo…" [0..576]; div.shop-name "Auro
- sketch.jpg (run 26): template — Built your 4×6 landscape slip with your shop name as the underlined header, the Qty/Name/Price Each/Total table, and the thank-you line with logo at the bottom. Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works


QtyNamePrice EachTo…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 25): template — Built your 6×4in landscape slip with your shop name as the underlined title, the Qty/Name/Price Each/Total table looping your items, the thank-you line and your Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works

QtyNamePrice EachTot…" [0..576]; div.sheet "Aurora M
- sketch.jpg (run 27): template — Built your 4×6 slip with the underlined shop name, the Qty/Name/Price Each/Total table, and the thank-you line beside your logo. I added a small order and shipp Layout failed: layout failed: Typical order: content wider than page (scrollWidth 584px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
    
      Order #102…" [8..584]; div.header "Aurora Map
- sketch.jpg (run 29): template — Built your landscape 4×6 slip with the underlined shop name, Qty/Name/Price Each/Total table, thank-you line and logo at the bottom. I used the shop name in pla Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works

Order #: 10234
Date:…" [0..576]; div.header "Aurora 
- sketch.jpg (run 28): template — Built your 4×6 landscape slip with the underlined shop name, Qty/Name/Price Each/Total table, thank-you line and logo — plus a compact order and shipping block  Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
Order #: 10234Date: 2…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 30): template — Built your 4×6 slip rotated right-side up — underlined shop name on top, Qty/Name/Price Each/Total table, with “Thank you for shopping!” and your logo at the bo Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works

QtyNamePrice EachTot…" [0..576]; div.shop "Aurora Maple
- sketch.jpg (run 31): template — Built your 4×6 landscape slip with the titled items table (Qty, Name, Price Each, Total), thank-you line and logo at the bottom — the shop name on the reference Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works


QtyNamePrice EachTo…" [0..576]; div.title "Aurora Mapl
- sketch.jpg (run 36): template — Built your 4×6 landscape slip with the underlined shop name, Qty/Name/Price Each/Total table, thank-you footer and logo. Mapped “3T Mugs” to {{ shop.name }} and Layout failed: layout failed: Typical order: content wider than page (scrollWidth 613px > page 384px); sticks out past page edge: div.wrapper "Aurora Maple Works

Order #: 10234   Dat…" [0..576]; div.header "Aurora 
- sketch.jpg (run 34): template — Built a landscape 4×6 bordered slip with your underlined shop name, Qty/Name/Price Each/Total table, thank-you footer and logo at lower right — plus compact ord Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
    
      
        O…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 32): template — Built your 4×6 landscape slip with the Qty, Name, Price Each and Total table up top, open space in the middle, and “Thank you for shopping!” with your logo alon Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Qty
        Name
        Price Each
    …" [0..576]; table "Qty
        Nam
- sketch.jpg (run 37): template — Built a compact 4×6 landscape slip with your bordered layout, underlined shop name, Qty/Name/Price Each/Total table, thank-you footer and logo. Added a small Or Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works

Order #10234
2026-11…" [0..576]; div.head "Aurora Maple
- sketch.jpg (run 38): template — Built a landscape 4×6 slip with your shop name underlined at the top, a Qty/Name/Price Each/Total table, ship-to and order details, plus your thank-you line and Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
    
      Order #: 1…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 39): template — Built your 4×6 landscape slip with the shop name underlined at the top, a Qty / Name / Price Each / Total table, and your thank-you line with logo at the bottom Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works


QtyNamePrice EachTo…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 40): template — Built your 4×6 landscape slip with the underlined shop title, Qty / Name / Price Each / Total table, thank-you line, and logo in a bordered frame. I treated “2T Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
    Order #: 10234  ·…" [0..576]; div.inner "Aurora Mapl
- sketch.jpg (run 41): template — Built your 4×6 landscape slip with the underlined shop name on top, a Qty / Name / Price Each / Total items table, and your thank-you line with logo at the bott Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    
      QtyName…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 42): template — Built your landscape 4×6 slip with the shop name underlined at top, Qty/Name/Price Each/Total table, plus order, ship-to and gift details in the open space, and Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works

Ship To: Emma Wilson…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 46): template — Built your 4×6 landscape slip with the shop name underlined at top, a Qty/Name/Price Each/Total table, your logo below it, and 'Thank you for shopping!' at the  Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works

QtyNamePrice EachTot…" [0..576]; div.shop-name "Aurora 
- sketch.jpg (run 44): template — Built your 4×6 landscape slip with the shop name underlined at top, a Qty/Name/Price Each/Total table, and Thank you for shopping! with your logo at the bottom  Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    
      QtyName…" [0..576]; div.shop "Aurora Maple
- sketch.jpg (run 47): template — Built your 4×6 landscape slip with the bordered table (Qty, Name, Price Each, Total), underlined shop name, thank-you footer and logo. Added a small order/date/ Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    Order #: 10234…" [0..576]; div.shop-name "Aurora 
- sketch.jpg (run 48): template — Built your 4×6 landscape slip with a bordered layout, Qty/Name/Price Each/Total table, shop name from your sketch (mapped to shop.name), order and shipping deta Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works

Order #10234 · 2026-…" [0..576]; div.header "Aurora Map
- sketch.jpg (run 45): template — Built your 4×6 landscape slip with the bordered layout, underlined shop name, Qty/Name/Price Each/Total table, thank-you footer and logo. The sketched shop name Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    
      
      …" [0..576]; div.shop-name "Aurora 
- sketch.jpg (run 49): template — Built your 4×6 landscape slip with the bordered Qty/Name/Price Each/Total table, underlined shop name, thank-you line and logo at the bottom. I used the shop na Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    Order #1023420…" [0..576]; div.meta "Order #10234
- sketch.jpg (run 50): template — Built your 4×6 landscape slip with the underlined shop name up top, a Qty / Name / Price Each / Total table, your logo at the bottom right, and “Thank you for s Layout failed: layout failed: Typical order: content wider than page (scrollWidth 576px > page 384px); sticks out past page edge: div.slip "Aurora Maple Works
  
    
      
      …" [0..576]; div.header "Aurora Map
- bad-blurry.png (run 1): template — 
- bad-blurry.png (run 4): template — 

