// Demo external order service for the Creatio virtual objects example.
// No dependencies. Orders are stored in memory and reset on restart.
const http = require("http");
const crypto = require("crypto");

const PORT = process.env.PORT || 8080;
const MAX_ORDERS = 500;
const SORTABLE = ["number", "name", "amount", "orderDate"];

let orders = [];
let counter = 0;

function nextNumber() {
  counter += 1;
  return "ORD-" + String(counter).padStart(4, "0");
}

function seed() {
  orders = [];
  counter = 0;
  const names = ["Laptops", "Desks", "Monitors", "Printers", "Headsets"];
  const now = new Date().toISOString();
  names.forEach((n, i) => {
    orders.push({
      id: crypto.randomUUID(),
      number: nextNumber(),
      name: `${n} #${i + 1}`,
      amount: (i + 1) * 250,
      orderDate: `2026-01-${String(i + 10).padStart(2, "0")}T00:00:00`,
      notes: `Seed order ${i + 1}`,
      createdOn: now,
      modifiedOn: now,
    });
  });
}
seed();
// Restore demo data every 24 hours.
setInterval(seed, 24 * 60 * 60 * 1000);

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

function validation(res, errors) {
  send(res, 400, {
    type: "https://tools.ietf.org/html/rfc9110#section-15.5.1",
    title: "One or more validation errors occurred.",
    status: 400,
    errors,
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 100000) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch (e) { reject(e); }
    });
  });
}

// Creatio sends PascalCase property names; accept both cases.
function pick(b, name) {
  const pascal = name[0].toUpperCase() + name.slice(1);
  return b[name] !== undefined ? b[name] : b[pascal];
}

function validate(b) {
  const errors = {};
  const name = pick(b, "name");
  const amount = Number(pick(b, "amount") ?? 0);
  const notes = pick(b, "notes");
  if (!name || String(name).trim() === "") errors.name = ["'name' is required."];
  else if (String(name).length > 250) errors.name = ["'name' must be 250 characters or fewer."];
  if (Number.isNaN(amount) || amount < 0) errors.amount = ["'amount' must be 0 or greater."];
  if (notes && String(notes).length > 500) errors.notes = ["'notes' must be 500 characters or fewer."];
  return errors;
}

function apply(order, b) {
  order.name = String(pick(b, "name"));
  order.amount = Number(pick(b, "amount") ?? 0);
  order.orderDate = pick(b, "orderDate") || null;
  order.notes = pick(b, "notes") || null;
  order.modifiedOn = new Date().toISOString();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts[0] !== "api" || parts[1] !== "orders" || parts.length > 3) {
    return send(res, 404, { title: "Not found" });
  }
  const id = parts[2];

  try {
    if (req.method === "GET" && !id) {
      const q = url.searchParams;
      const search = (q.get("search") || "").toLowerCase();
      const orderBy = SORTABLE.includes(q.get("orderBy")) ? q.get("orderBy") : "number";
      const dir = q.get("direction") === "desc" ? -1 : 1;
      const skip = Math.max(0, parseInt(q.get("skip") || "0", 10) || 0);
      const take = Math.max(0, parseInt(q.get("take") || "0", 10) || 0);
      let list = orders.filter((o) => !search ||
        [o.number, o.name, o.notes].some((v) => v && v.toLowerCase().includes(search)));
      list.sort((a, b) => {
        const x = a[orderBy], y = b[orderBy];
        if (x === y) return 0;
        if (x === null || x === undefined) return -dir;
        if (y === null || y === undefined) return dir;
        return x > y ? dir : -dir;
      });
      list = list.slice(skip, take === 0 ? undefined : skip + take);
      return send(res, 200, list);
    }

    if (req.method === "GET" && id) {
      const o = orders.find((x) => x.id === id);
      return o ? send(res, 200, o) : send(res, 404, { title: "Not found" });
    }

    if (req.method === "POST" && !id) {
      const b = await readBody(req);
      const errors = validate(b);
      if (Object.keys(errors).length) return validation(res, errors);
      if (orders.length >= MAX_ORDERS) {
        return send(res, 409, { title: `The demo service stores up to ${MAX_ORDERS} orders.` });
      }
      const now = new Date().toISOString();
      const o = { id: pick(b, "id") || crypto.randomUUID(), number: nextNumber(), createdOn: now };
      apply(o, b);
      orders.push(o);
      return send(res, 201, o);
    }

    if (req.method === "PUT" && id) {
      const o = orders.find((x) => x.id === id);
      if (!o) return send(res, 404, { title: "Not found" });
      const b = await readBody(req);
      const errors = validate(b);
      if (Object.keys(errors).length) return validation(res, errors);
      apply(o, b);
      return send(res, 204);
    }

    if (req.method === "DELETE" && id) {
      const i = orders.findIndex((x) => x.id === id);
      if (i < 0) return send(res, 404, { title: "Not found" });
      orders.splice(i, 1);
      return send(res, 204);
    }

    return send(res, 405, { title: "Method not allowed" });
  } catch (e) {
    return send(res, 400, { title: "Invalid request body" });
  }
});

server.listen(PORT, () => console.log(`External orders service on port ${PORT}`));