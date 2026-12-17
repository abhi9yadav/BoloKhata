# BoloKhata — Voice-First Canteen Order Ledger

**Author:** Abhinav Yadav  
**Research date:** 17 December 2026  
**Location:** [Exact canteen name and location]  
**Target person:** [Actual name of the canteen operator] — responsible for recording customer orders.

## 1. Problem statement 

1. At a canteen near my college, I observed the operator recording customer orders by hand in a notebook.
2. Orders may contain several items, such as an aloo paratha, a Coke, ice cream or Kurkure, which are written down individually.
3. This requires manual recording of item names and quantities for each customer.
4. A voice-first order ledger could reduce this repetitive work while calculating bills from a predefined menu and tracking items sold.
5. I propose a small tool that turns spoken orders into editable records, allowing the operator to verify and save them without writing each item manually.

## 2. Existing solutions and why they may not fit

### 2.1 Petpooja — Food Court and Canteen POS

Petpooja provides billing, customer accounts, inventory allocation, QR-based ordering and reporting for food courts and canteens.

**Fit for my target person:** The observed workflow is a notebook-based order ledger, not a multi-counter POS operation. Introducing a broader POS system may require more setup and changes to the existing workflow than this small problem warrants. The published canteen product page does not describe staff dictating a complete named order in one natural-language sentence. My proposed tool focuses on that particular interaction rather than replacing all canteen operations.

### 2.2 Zoho Inventory — Inventory and Order Management

Zoho Inventory offers stock tracking, sales and purchase order management, price lists, batch tracking and inventory reports.

**Fit for my target person:** Its general-purpose inventory workflow covers more business operations than the canteen operator currently needs. Recording a small multi-item customer order through conventional item and order forms could still require repeated screen interactions. My proposed tool instead focuses on capturing the entire spoken order, resolving items against a local price catalogue, and presenting an editable bill before saving. The actual usability difference and the operator's preferences will be checked during fieldwork.

## 3. Sources for review 

The following official product pages were reviewed with AI assistance on 17 December 2026. I will read both pages myself and verify these notes before submitting the research.

### Source 1 — Petpooja: Food Court and Canteen POS

URL: https://www.petpooja.com/poss/food-court-and-canteen-pos-software

- Describes managing several food counters, billing and inventory through a common POS system.
- Explains customer account facilities, QR ordering and reports for sales and inventory.
- Helps establish which standard POS features are relevant and which can be omitted from a small notebook-replacement tool.

### Source 2 — Zoho Inventory: List of Features

URL: https://www.zoho.com/us/inventory/kb/general-overview/zom-feature-list.html

- Describes item management, price lists and sales and purchase order workflows.
- Covers stock tracking, inventory reporting and transaction activity logs.
- Helps identify which conventional inventory features are useful for a small canteen and which broader workflows can be omitted from the initial tool.

## 4. Proposed tool and scope

The minimum workflow is: speak or type a customer order, resolve items against the collected menu, preview and correct quantities, calculate the bill, and confirm the order. The tool will save confirmed orders and track sales quantities. Packaged items can have stock deducted if reliable opening-stock data is available; freshly prepared items will be tracked as units sold rather than assuming raw-material consumption.

Prices and totals will come from the local catalogue, not from AI-generated values. Unknown products, ambiguous quantities and invalid entries must be flagged for correction. A manual text-entry fallback will be available if speech recognition fails. The tool will read the personally collected `data.csv` and produce a useful item-wise sales and billing summary. Credit tracking is outside the initial scope unless fieldwork establishes that it is needed.


