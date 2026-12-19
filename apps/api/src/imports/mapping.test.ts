import { describe, expect, it } from "vitest";
import { decodeCsv, parseCsv, readTable, toCsv } from "./csv";
import {
  parseAmount,
  parseCustomers,
  parseInventory,
  parseProducts,
  parseWeightUnit,
} from "./mapping";

const table = (csv: string) => readTable(Buffer.from(csv, "utf8"));

// A trimmed Shopify product export (same columns and row layout as Shopify's).
const SHOPIFY = `Handle,Title,Body (HTML),Vendor,Product Category,Type,Tags,Published,Option1 Name,Option1 Value,Option1 Linked To,Option2 Name,Option2 Value,Option2 Linked To,Option3 Name,Option3 Value,Option3 Linked To,Variant SKU,Variant Grams,Variant Inventory Tracker,Variant Inventory Qty,Variant Inventory Policy,Variant Fulfillment Service,Variant Price,Variant Compare At Price,Variant Requires Shipping,Variant Taxable,Variant Barcode,Image Src,Image Position,Image Alt Text,Gift Card,SEO Title,SEO Description,Google Shopping / Gender,Variant Image,Variant Weight Unit,Variant Tax Code,Cost per item,Status
black-dantel-abaya,C 3007 Black Dantel Abaya,"<p>Soft dantel, <b>lined</b>.</p>",Silsila,Apparel & Accessories > Clothing,Abaya,"Black, Dantel, New",true,Size,XS,,Length,52,,,,,C3007-XS-52,0,shopify,3,deny,manual,"41,800.00",45000.00,true,true,'0123,https://cdn.shopify.com/a.jpg,1,Front,false,,,,https://cdn.shopify.com/a.jpg,kg,,12000,active
black-dantel-abaya,,,,,,,,,XS,,,54,,,,,C3007-XS-54,0,shopify,0,deny,manual,41800.00,,true,true,,https://cdn.shopify.com/b.jpg,2,Back,,,,,,kg,,,
black-dantel-abaya,,,,,,,,,S,,,52,,,,,C3007-S-52,0,shopify,5,continue,manual,41800.00,,true,true,,,,,,,,,,kg,,,
black-dantel-abaya,,,,,,,,,,,,,,,,,,,,,,,,,,,,https://cdn.shopify.com/c.jpg,3,Detail,,,,,,,,,
plain-sheila,Plain Sheila,Simple,Silsila,,Sheila,,false,Title,Default Title,,,,,,,,SH-1,0,,,deny,manual,2500,,true,true,,,,,false,,,,,kg,,,draft
`;

describe("CSV reading", () => {
  it("handles quotes, line breaks, semicolons, BOM and Excel's Windows-1252", () => {
    expect(parseCsv('a,"b, c","d ""q"""\r\n1,"two\nlines",3\n\n')).toEqual([
      ["a", "b, c", 'd "q"'],
      ["1", "two\nlines", "3"],
    ]);
    expect(parseCsv("name;price\nAbaya;12,50")).toEqual([
      ["name", "price"],
      ["Abaya", "12,50"],
    ]);
    expect(decodeCsv(Buffer.from(`${String.fromCharCode(0xfeff)}Title\nCafé`, "utf8"))).toBe(
      "Title\nCafé",
    );
    expect(decodeCsv(Buffer.from([0x43, 0x61, 0x66, 0xe9]))).toBe("Café"); // latin-1 é
  });

  it("writes Excel-friendly CSV and neutralises formulas", () => {
    const out = toCsv(
      ["A", "B"],
      [
        ["=1+1", 'say "hi", ok'],
        [-5, null],
      ],
    );
    expect(out).toBe(`${String.fromCharCode(0xfeff)}A,B\r\n'=1+1,"say ""hi"", ok"\r\n-5,\r\n`);
  });

  it("reads amounts written many ways", () => {
    expect(parseAmount("41,800.00", "PKR")).toBe(41800);
    expect(parseAmount("Rs 1,234", "PKR")).toBe(1234);
    expect(parseAmount("12,50", "EUR")).toBe(1250);
    expect(parseAmount("1.234,50 €", "EUR")).toBe(123450);
    expect(parseAmount("AED 550", "AED")).toBe(55000);
    expect(parseAmount("", "AED")).toBeNull();
    expect(Number.isNaN(parseAmount("free", "AED"))).toBe(true);
  });
});

describe("products", () => {
  it("reads a Shopify export: variants, images, prices, stock and drafts", () => {
    const r = parseProducts(table(SHOPIFY), "PKR");
    expect(r.format).toBe("shopify");
    expect(r.items).toHaveLength(2);
    const [abaya, sheila] = r.items;
    expect(abaya).toMatchObject({
      handle: "black-dantel-abaya",
      title: "C 3007 Black Dantel Abaya",
      vendor: "Silsila",
      category: "Abaya",
      tags: ["Black", "Dantel", "New"],
      status: "active",
      options: [
        { name: "Size", values: ["XS", "S"] },
        { name: "Length", values: ["52", "54"] },
      ],
    });
    expect(abaya!.body_html).toBe("<p>Soft dantel, <b>lined</b>.</p>");
    expect(abaya!.images.map((i) => i.src)).toEqual([
      "https://cdn.shopify.com/a.jpg",
      "https://cdn.shopify.com/b.jpg",
      "https://cdn.shopify.com/c.jpg",
    ]);
    expect(
      abaya!.variants.map((v) => [
        v.values.join("/"),
        v.sku,
        v.price_minor,
        v.qty,
        v.continue_selling,
      ]),
    ).toEqual([
      ["XS/52", "C3007-XS-52", 41800, 3, false],
      ["XS/54", "C3007-XS-54", 41800, 0, false],
      ["S/52", "C3007-S-52", 41800, 5, true],
    ]);
    expect(abaya!.variants[0]).toMatchObject({
      compare_at_minor: 45000,
      cost_minor: 12000,
      barcode: "0123",
      track: true,
    });
    expect(sheila).toMatchObject({ handle: "plain-sheila", options: [], status: "draft" });
    expect(sheila!.variants).toHaveLength(1);
    expect(sheila!.variants[0]).toMatchObject({ sku: "SH-1", price_minor: 2500, track: false });
    expect(r.columns.find((c) => c.header === "Google Shopping / Gender")!.used_as).toBeNull();
    expect(r.issues).toEqual([]);
  });

  it("reads WooCommerce exports (variable products and their variations)", () => {
    const csv = `ID,Type,SKU,Name,Published,Short description,Description,In stock?,Stock,Sale price,Regular price,Categories,Tags,Images,Parent,Attribute 1 name,Attribute 1 value(s)
10,variable,ABY,Nida Abaya,1,Light,,1,,,,"Abayas > Nida",summer,"https://x.com/1.jpg, https://x.com/2.jpg",,Size,"S, M"
11,variation,ABY-S,Nida Abaya - S,1,,,1,4,90,120,,,,id:10,Size,S
12,variation,ABY-M,Nida Abaya - M,1,,,1,2,,120,,,,ABY,Size,M
13,simple,SCARF,Scarf,0,,Silk scarf,1,7,,35,Accessories,,https://x.com/s.jpg,,,`;
    const r = parseProducts(table(csv), "AED");
    expect(r.format).toBe("woocommerce");
    const [abaya, scarf] = r.items;
    expect(abaya).toMatchObject({
      title: "Nida Abaya",
      category: "Nida",
      options: [{ name: "Size", values: ["S", "M"] }],
    });
    expect(
      abaya!.variants.map((v) => [v.values[0], v.price_minor, v.compare_at_minor, v.qty]),
    ).toEqual([
      ["S", 9000, 12000, 4],
      ["M", 12000, null, 2],
    ]);
    expect(abaya!.images).toHaveLength(2);
    expect(scarf).toMatchObject({
      title: "Scarf",
      status: "draft",
      body_html: "<p>Silk scarf</p>",
    });
    expect(scarf!.variants[0]).toMatchObject({ price_minor: 3500, qty: 7 });
  });

  it("reads a hand-made sheet: one row per variant, loose column names", () => {
    const csv = `product name,colour,size,price,stock,image url
Kaftan,colour,size,,,
`;
    // Names in row 1 are headers; option names come from "Option1 Name" columns, so use them:
    const sheet = `Name,Option1 Name,Option1 Value,Price,Qty,Image URL
Kaftan,Color,Black,"1,500",3,https://x.com/k.jpg
Kaftan,,Beige,"1,500",
Shawl,,,800,10,`;
    void csv;
    const r = parseProducts(table(sheet), "PKR");
    expect(r.format).toBe("spreadsheet");
    expect(
      r.items.map((p) => [
        p.title,
        p.handle,
        p.options.map((o) => o.values.join("|")),
        p.variants.length,
      ]),
    ).toEqual([
      ["Kaftan", null, ["Black|Beige"], 2],
      ["Shawl", null, [], 1],
    ]);
    expect(r.items[1]!.variants[0]).toMatchObject({ price_minor: 800, qty: 10, track: true });
  });

  it("reports rows it can't use", () => {
    const r = parseProducts(table("Title,Price\n,10\nCap,ten\nHat,"), "USD");
    expect(r.items.map((p) => p.title)).toEqual(["Cap", "Hat"]);
    expect(r.issues.map((i) => [i.row, i.level])).toEqual([
      [2, "error"],
      [3, "warning"],
      [3, "warning"],
      [4, "warning"],
    ]);
    expect(r.items.every((p) => p.status === "draft")).toBe(true);
  });
});

describe("customers", () => {
  it("reads a Shopify customer export", () => {
    const csv = `Customer ID,First Name,Last Name,Email,Accepts Email Marketing,Default Address Company,Default Address Address1,Default Address Address2,Default Address City,Default Address Province Code,Default Address Country Code,Default Address Zip,Default Address Phone,Phone,Accepts SMS Marketing,Total Spent,Total Orders,Note,Tax Exempt,Tags
'123,Ayesha,Khan,AYESHA@example.com,yes,,12 Mall Road,,Lahore,PB,PK,'54000,+92 300 1112223,'+923001112223,no,100.00,2,VIP,no,"vip, eid"
'124,,,,no,,,,,,,,,,,0,0,,no,
'125,Sara,,sara@example.com,no,,,,,,Pakistan,,,,,0,0,,,`;
    const r = parseCustomers(table(csv));
    expect(r.format).toBe("shopify");
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({
      email: "ayesha@example.com",
      first_name: "Ayesha",
      last_name: "Khan",
      phone: "+923001112223",
      accepts_marketing: true,
      tags: ["vip", "eid"],
      note: "VIP",
      address: {
        address1: "12 Mall Road",
        city: "Lahore",
        region: "PB",
        country: "PK",
        postal_code: "54000",
      },
    });
    expect(r.items[1]).toMatchObject({ email: "sara@example.com", address: null });
    expect(r.issues).toEqual([
      { row: 3, level: "error", message: expect.stringContaining("No email") },
    ]);
  });

  it("splits a single name column and recognises country names", () => {
    const r = parseCustomers(
      table("Full name,E-mail,Street,Town,Country\nAli Raza,ali@x.com,1 Canal Rd,Lahore,pakistan"),
    );
    expect(r.items[0]).toMatchObject({
      first_name: "Ali",
      last_name: "Raza",
      address: { country: "PK", city: "Lahore" },
    });
  });
});

describe("weight and customs details", () => {
  it("reads Shopify's grams in the variant's weight unit; 0 grams means no weight", () => {
    const csv = `Handle,Title,Option1 Name,Option1 Value,Variant SKU,Variant Grams,Variant Weight Unit,Variant Price
tee,Tee,Size,S,T-S,500,kg,10
tee,,,M,T-M,454,lb,10
tee,,,L,T-L,0,kg,10
tee,,,XL,T-XL,0.2,kg,10`;
    const r = parseProducts(table(csv), "USD");
    expect(r.items[0]!.variants.map((v) => [v.weight, v.weight_unit])).toEqual([
      [0.5, "kg"],
      [1.001, "lb"],
      [undefined, undefined],
      [0.2, "g"],
    ]);
  });

  it("takes a weight column's unit from its name, a unit column or the store", () => {
    const woo = parseProducts(table("Name,Regular price,Weight (lbs)\nMug,5,1.5"), "USD");
    expect(woo.items[0]!.variants[0]).toMatchObject({ weight: 1.5, weight_unit: "lb" });
    const sheet = parseProducts(table("Title,Price,Weight,Weight unit\nCup,5,250,Grams"), "USD");
    expect(sheet.items[0]!.variants[0]).toMatchObject({ weight: 250, weight_unit: "g" });
    const store = parseProducts(table('Title,Price,Weight\nBowl,5,"0,75"'), "USD", "lb");
    expect(store.items[0]!.variants[0]).toMatchObject({ weight: 0.75, weight_unit: "lb" });
    expect(parseWeightUnit("Kilograms")).toBe("kg");
    expect(parseWeightUnit("stone")).toBeNull();
  });

  it("reads HS codes and countries of origin, warning about ones it can't use", () => {
    const csv = `Title,Price,Weight,HS Code,Country of Origin
Scarf,20,heavy,6214.10,Pakistan
Shawl,30,0.4,12,ZZ`;
    const r = parseProducts(table(csv), "USD");
    expect(r.items[0]!.variants[0]).toMatchObject({ hs_code: "621410", country_of_origin: "PK" });
    expect(r.items[0]!.variants[0]!.weight).toBeUndefined();
    expect(r.items[1]!.variants[0]).toMatchObject({ weight: 0.4, weight_unit: "kg" });
    expect(r.items[1]!.variants[0]!.hs_code).toBeUndefined();
    expect(r.issues.map((i) => i.message)).toEqual([
      expect.stringContaining('weight "heavy"'),
      expect.stringContaining('HS code "12"'),
      expect.stringContaining('country of origin "ZZ"'),
    ]);
  });
});

describe("inventory", () => {
  it("reads Shopify's inventory file (on hand new, one row per location)", () => {
    const csv = `Handle,Title,Option1 Name,Option1 Value,Option2 Name,Option2 Value,Option3 Name,Option3 Value,SKU,HS Code,COO,Location,Bin name,Incoming (not editable),Unavailable (not editable),Committed (not editable),Available (not editable),On hand (current),On hand (new)
black-dantel-abaya,C 3007,Size,XS,Length,52,,,C3007-XS-52,,,Shop,,0,0,0,3,3,7
black-dantel-abaya,C 3007,Size,XS,Length,52,,,C3007-XS-52,,,Warehouse,,0,0,0,1,1,2
plain-sheila,Plain Sheila,Title,Default Title,,,,,,,,Shop,,0,0,0,4,4,`;
    const r = parseInventory(table(csv));
    expect(r.format).toBe("shopify");
    // Kept per location; the store's locations are matched when the file is previewed.
    expect(r.items).toEqual([
      expect.objectContaining({ sku: "C3007-XS-52", location: "Shop", quantity: 7 }),
      expect.objectContaining({ sku: "C3007-XS-52", location: "Warehouse", quantity: 2 }),
      expect.objectContaining({
        sku: null,
        handle: "plain-sheila",
        values: [],
        location: "Shop",
        quantity: 4,
        is_on_hand: true,
      }),
    ]);
    expect(r.issues).toEqual([]);
  });

  it("accepts a simple SKU + quantity sheet", () => {
    const r = parseInventory(table("SKU,Quantity\nA-1,5\nA-2,x\n,3"));
    expect(r.items).toEqual([
      expect.objectContaining({ sku: "A-1", quantity: 5, is_on_hand: false }),
    ]);
    expect(r.issues.map((i) => i.row)).toEqual([3, 4]);
  });
});
