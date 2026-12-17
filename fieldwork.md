# BoloKhata — Fieldwork

**Author:** Abhinav Yadav  
**Site:** Tirath Raj Canteen, MNNIT Allahabad, Prayagraj  
**Visit date:** 17 December 2026 (based on the date of the fieldwork report; confirm before submission)  
**Observation start:** 12:32 PM IST  
**Observation end:** 2:10 PM IST  
**Observation duration:** 23 minutes  
**Person interviewed:** Tirathraj  
**Role:** Canteen owner

## 1. On-site observation

The canteen currently uses a paper-based system to record customer orders. The owner writes down the items and quantities ordered by students on pieces of paper. The purpose of my visit was to understand how this workflow affects order entry during busy periods and how the owner manages stock and payments.

The conversation revealed that the problem is not simply the absence of billing software. The owner also faces barriers to using conventional computer-based systems, including typing, computer operation and English-language interfaces.

## 2. Photographic evidence

### Photo 1 — Canteen exterior

![Tirath Raj Canteen exterior](evidence)

- Description: Exterior of the canteen, seating area, menu display and service counter.
- Timestamp in the supplied WhatsApp filename: 17 December 2026, 13:09:56.
- Original capture timestamp: Pending verification from the phone or original photograph. The filename timestamp is later than the reported observation interval and is not proof that the photo was taken during that interval.

### Photo 2 — Order-recording workflow

- Photograph: Pending; add the second genuine photograph to `evidence/` and link it here.
- Capture date and time: Pending.
- Description: Pending. A photograph of the order-recording area or paper-based workflow would be useful, provided the owner permits it and customer information is not exposed.

## 3. Conversation with the canteen owner

**Name:** Tirathraj  
**Role:** Owner

The following are paraphrased from my conversation notes, not verbatim quotations.

### Three things he told me

1. **Paper-based order recording:** He writes customer orders on pieces of paper instead of using a digital billing or order management system.
2. **Rush-hour delays and barriers to digital adoption:** During busy hours, students sometimes have to wait longer to place their orders. Writing and managing each order on paper becomes difficult. He also finds conventional computer-based inventory systems difficult to operate because typing every order is complicated for him and he does not know English. He indicated that adopting a computer-based system is not affordable or practical for him; the specific cost constraint was not quantified.
3. **Stock and payment tracking:** He has difficulty keeping track of inventory, identifying which products are about to go out of stock, and tracking payments.

### One thing that surprised me

I was surprised that the difficulty was not limited to handling rush-hour crowds. Incorrectly written orders and subsequent modifications make the paper-based workflow harder to manage. The owner's difficulty with typing and English also makes a conventional digital system less accessible, even if it offers billing and inventory features.

### Implications for the implementation

Based on these findings, BoloKhata should prioritize a Hindi/Hinglish voice-first order interface instead of requiring the owner to type every item. It should display an editable order preview before saving, calculate prices from a predefined product catalogue, support corrections, and track stock and payments. A simple mobile-friendly interface and manual fallback should be retained. These are proposed design decisions, not claims of measured improvements or confirmed adoption.

## 4. Raw data collection

**File:** [data.csv](data.csv)  
**Collection method:** Pending the actual collection notes (how orders, quantities, prices and timestamps were personally recorded and verified).  
**Number of real entries documented in the supplied CSV:** 0 (header only at the time of this update).  


The CSV uses one row per item, with items belonging to the same order sharing an order ID. Prices are recorded in INR. Record only actual observations and leave unmeasured optional fields blank. Use anonymous customer identifiers, and do not invent missing values. Once real entries have been added, update this section with the collection method, actual row count and number of distinct orders.


