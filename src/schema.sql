-- IT PARADISE Business OS — schema (idempotent)
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','sales','tech')),
  categories TEXT DEFAULT '',          -- comma list of category slugs for round-robin assignment
  target NUMERIC DEFAULT 0,            -- monthly target (₹ for sales, jobs for tech)
  active BOOLEAN DEFAULT TRUE,
  last_assigned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attendance (
  id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL DEFAULT CURRENT_DATE, check_in TIMESTAMPTZ, check_out TIMESTAMPTZ,
  location TEXT, UNIQUE(user_id, day)
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  blurb TEXT, icon TEXT, subtypes TEXT DEFAULT '', sort INT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS brands (id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL, logo_id INT, sort INT DEFAULT 0);

CREATE TABLE IF NOT EXISTS media (
  id SERIAL PRIMARY KEY, filename TEXT, mime TEXT, data BYTEA, kind TEXT DEFAULT 'image',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  sku TEXT UNIQUE,
  model TEXT,
  category_id INT REFERENCES categories(id),
  subtype TEXT,
  brand_id INT REFERENCES brands(id),
  art TEXT,                          -- built-in illustration key
  image_ids INT[] DEFAULT '{}',
  price NUMERIC DEFAULT 0,           -- sell price (excl GST); 0 = on request
  mrp NUMERIC DEFAULT 0,
  buy_price NUMERIC DEFAULT 0,
  gst_rate NUMERIC DEFAULT 18,
  hsn TEXT,
  highlights TEXT[] DEFAULT '{}',
  specs JSONB DEFAULT '[]',          -- [{k,v}]
  description TEXT,
  faq JSONB DEFAULT '[]',
  warranty_months INT DEFAULT 12,
  stock INT DEFAULT 0,
  reserved INT DEFAULT 0,
  min_stock INT DEFAULT 0,
  best_seller BOOLEAN DEFAULT FALSE,
  published BOOLEAN DEFAULT TRUE,
  serial_tracked BOOLEAN DEFAULT TRUE,
  meta_title TEXT, meta_desc TEXT,
  related INT[] DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sectors (
  id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, icon TEXT,
  headline TEXT, intro TEXT, packages JSONB DEFAULT '[]', form_fields JSONB DEFAULT '[]', sort INT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS banners (id SERIAL PRIMARY KEY, title TEXT, subtitle TEXT, image_id INT, link TEXT, active BOOLEAN DEFAULT TRUE, sort INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS pages (slug TEXT PRIMARY KEY, title TEXT, body TEXT, meta_title TEXT, meta_desc TEXT, updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS gallery (id SERIAL PRIMARY KEY, image_id INT, caption TEXT, sort INT DEFAULT 0);

-- CRM ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, company TEXT, phone TEXT, email TEXT,
  city TEXT, address TEXT, gstin TEXT, type TEXT DEFAULT 'retail',
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customers_phone ON customers(phone);

CREATE TABLE IF NOT EXISTS leads (
  id SERIAL PRIMARY KEY,
  customer_id INT REFERENCES customers(id),
  name TEXT NOT NULL, company TEXT, phone TEXT, email TEXT, city TEXT,
  need TEXT, category TEXT, product_id INT REFERENCES products(id), quantity TEXT,
  budget TEXT, source TEXT NOT NULL DEFAULT 'manual', source_detail TEXT,
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new','contacted','demo','quotation','negotiation','won','lost')),
  priority TEXT DEFAULT 'warm' CHECK (priority IN ('hot','warm','cold')),
  score INT DEFAULT 50,
  value NUMERIC DEFAULT 0,
  owner_id INT REFERENCES users(id),
  lost_reason TEXT,
  duplicate_of INT,
  next_followup_at TIMESTAMPTZ,
  external_id TEXT,
  created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leads_phone ON leads(phone);
CREATE INDEX IF NOT EXISTS leads_owner ON leads(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS leads_ext ON leads(source, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS activities (
  id SERIAL PRIMARY KEY, lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
  customer_id INT REFERENCES customers(id), user_id INT REFERENCES users(id),
  type TEXT NOT NULL, -- note, call, whatsapp, visit, email, system, stage, quote, payment
  body TEXT, meta JSONB DEFAULT '{}', created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS act_lead ON activities(lead_id);

CREATE TABLE IF NOT EXISTS followups (
  id SERIAL PRIMARY KEY, lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
  user_id INT REFERENCES users(id), due_at TIMESTAMPTZ NOT NULL, type TEXT DEFAULT 'call',
  note TEXT, auto_nudge BOOLEAN DEFAULT TRUE, done BOOLEAN DEFAULT FALSE, done_at TIMESTAMPTZ,
  reminded BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (  -- WhatsApp / email / social inbox
  id SERIAL PRIMARY KEY, channel TEXT NOT NULL DEFAULT 'whatsapp', lead_id INT REFERENCES leads(id) ON DELETE SET NULL,
  phone TEXT, direction TEXT NOT NULL CHECK (direction IN ('in','out')), body TEXT,
  media_url TEXT, wa_id TEXT, status TEXT DEFAULT 'sent', user_id INT REFERENCES users(id),
  is_bot BOOLEAN DEFAULT FALSE, read BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS msg_phone ON messages(phone);

CREATE TABLE IF NOT EXISTS bot_sessions (phone TEXT PRIMARY KEY, step TEXT, data JSONB DEFAULT '{}', updated_at TIMESTAMPTZ DEFAULT now());

CREATE TABLE IF NOT EXISTS quotations (
  id SERIAL PRIMARY KEY, number TEXT UNIQUE, lead_id INT REFERENCES leads(id), customer_id INT REFERENCES customers(id),
  user_id INT REFERENCES users(id), template TEXT, validity_days INT DEFAULT 7,
  payment_terms TEXT DEFAULT '50% advance', warranty TEXT DEFAULT '1 year', notes TEXT,
  subtotal NUMERIC DEFAULT 0, discount NUMERIC DEFAULT 0, gst NUMERIC DEFAULT 0, total NUMERIC DEFAULT 0,
  margin NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','approved','sent','accepted','rejected','converted')),
  approved_by INT REFERENCES users(id), opened_count INT DEFAULT 0, last_opened_at TIMESTAMPTZ,
  token TEXT, version INT DEFAULT 1, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS quotation_items (
  id SERIAL PRIMARY KEY, quotation_id INT REFERENCES quotations(id) ON DELETE CASCADE,
  product_id INT REFERENCES products(id), description TEXT, qty NUMERIC DEFAULT 1, rate NUMERIC DEFAULT 0,
  buy_rate NUMERIC DEFAULT 0, gst_rate NUMERIC DEFAULT 18, amount NUMERIC DEFAULT 0
);
CREATE TABLE IF NOT EXISTS quote_templates (id SERIAL PRIMARY KEY, name TEXT, items JSONB DEFAULT '[]');

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY, number TEXT UNIQUE, quotation_id INT REFERENCES quotations(id), lead_id INT REFERENCES leads(id),
  customer_id INT REFERENCES customers(id), user_id INT REFERENCES users(id),
  subtotal NUMERIC DEFAULT 0, discount NUMERIC DEFAULT 0, gst NUMERIC DEFAULT 0, total NUMERIC DEFAULT 0, margin NUMERIC DEFAULT 0,
  advance_required NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'waiting_payment' CHECK (status IN ('waiting_payment','confirmed','scheduled','partially_delivered','delivered','completed','cancelled')),
  delivery_date DATE, technician_id INT REFERENCES users(id), notes TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY, order_id INT REFERENCES orders(id) ON DELETE CASCADE, product_id INT REFERENCES products(id),
  description TEXT, qty NUMERIC, rate NUMERIC, buy_rate NUMERIC DEFAULT 0, gst_rate NUMERIC DEFAULT 18, amount NUMERIC,
  delivered_qty NUMERIC DEFAULT 0
);

CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY, number TEXT UNIQUE, order_id INT REFERENCES orders(id), customer_id INT REFERENCES customers(id),
  date DATE DEFAULT CURRENT_DATE, due_date DATE, subtotal NUMERIC, gst NUMERIC, total NUMERIC, paid NUMERIC DEFAULT 0,
  place_of_supply TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY, number TEXT, invoice_id INT REFERENCES invoices(id), order_id INT REFERENCES orders(id),
  customer_id INT REFERENCES customers(id), amount NUMERIC NOT NULL, mode TEXT DEFAULT 'UPI', reference TEXT,
  kind TEXT DEFAULT 'payment', user_id INT REFERENCES users(id), date DATE DEFAULT CURRENT_DATE, created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS suppliers (id SERIAL PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, gstin TEXT, address TEXT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS purchase_orders (
  id SERIAL PRIMARY KEY, number TEXT UNIQUE, supplier_id INT REFERENCES suppliers(id), status TEXT DEFAULT 'draft'
  CHECK (status IN ('draft','sent','received','cancelled')), total NUMERIC DEFAULT 0, notes TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS purchase_order_items (id SERIAL PRIMARY KEY, po_id INT REFERENCES purchase_orders(id) ON DELETE CASCADE, product_id INT REFERENCES products(id), qty NUMERIC, rate NUMERIC);
CREATE TABLE IF NOT EXISTS purchases (  -- purchase bill / stock-in
  id SERIAL PRIMARY KEY, number TEXT, supplier_id INT REFERENCES suppliers(id), po_id INT REFERENCES purchase_orders(id),
  bill_no TEXT, bill_date DATE DEFAULT CURRENT_DATE, subtotal NUMERIC DEFAULT 0, gst NUMERIC DEFAULT 0, total NUMERIC DEFAULT 0,
  paid NUMERIC DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS purchase_items (id SERIAL PRIMARY KEY, purchase_id INT REFERENCES purchases(id) ON DELETE CASCADE, product_id INT REFERENCES products(id), qty NUMERIC, rate NUMERIC, gst_rate NUMERIC DEFAULT 18, serials TEXT[] DEFAULT '{}');
CREATE TABLE IF NOT EXISTS supplier_payments (id SERIAL PRIMARY KEY, supplier_id INT REFERENCES suppliers(id), purchase_id INT REFERENCES purchases(id), amount NUMERIC, mode TEXT, reference TEXT, date DATE DEFAULT CURRENT_DATE);

CREATE TABLE IF NOT EXISTS stock_moves (
  id SERIAL PRIMARY KEY, product_id INT REFERENCES products(id), qty NUMERIC NOT NULL, kind TEXT NOT NULL, -- in, out, adjust
  ref TEXT, user_id INT REFERENCES users(id), note TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS serials (
  id SERIAL PRIMARY KEY, serial TEXT UNIQUE NOT NULL, product_id INT REFERENCES products(id),
  purchase_id INT REFERENCES purchases(id), order_id INT REFERENCES orders(id), customer_id INT REFERENCES customers(id),
  status TEXT DEFAULT 'in_stock', purchased_at DATE, sold_at DATE, warranty_until DATE, job_id INT
);

CREATE TABLE IF NOT EXISTS jobs (  -- installation jobs + service tickets
  id SERIAL PRIMARY KEY, number TEXT UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('installation','service','preventive')),
  order_id INT REFERENCES orders(id), customer_id INT REFERENCES customers(id), amc_id INT,
  title TEXT, issue TEXT, category TEXT, coverage TEXT DEFAULT 'paid', -- warranty, amc, paid, free
  technician_id INT REFERENCES users(id), scheduled_at TIMESTAMPTZ, address TEXT, location TEXT,
  status TEXT DEFAULT 'open' CHECK (status IN ('open','assigned','on_the_way','in_progress','completed','closed','cancelled')),
  checklist JSONB DEFAULT '[]', photos_before INT[] DEFAULT '{}', photos_after INT[] DEFAULT '{}',
  otp TEXT, otp_verified BOOLEAN DEFAULT FALSE, signature_id INT, collected NUMERIC DEFAULT 0,
  source TEXT DEFAULT 'manual', phone TEXT, notes TEXT, track_token TEXT,
  created_at TIMESTAMPTZ DEFAULT now(), completed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS amcs (
  id SERIAL PRIMARY KEY, number TEXT, customer_id INT REFERENCES customers(id), title TEXT, start_date DATE, end_date DATE,
  amount NUMERIC DEFAULT 0, visits_per_year INT DEFAULT 4, status TEXT DEFAULT 'active', notes TEXT,
  reminded JSONB DEFAULT '[]', created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tasks (id SERIAL PRIMARY KEY, title TEXT, user_id INT REFERENCES users(id), due DATE DEFAULT CURRENT_DATE, done BOOLEAN DEFAULT FALSE, created_by INT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, title TEXT, body TEXT, link TEXT, read BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT now());
CREATE INDEX IF NOT EXISTS notif_user ON notifications(user_id, read);
CREATE TABLE IF NOT EXISTS automations (key TEXT PRIMARY KEY, name TEXT, description TEXT, trigger TEXT, action TEXT, enabled BOOLEAN DEFAULT TRUE, config JSONB DEFAULT '{}', runs INT DEFAULT 0, last_run TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS audit_log (id SERIAL PRIMARY KEY, user_id INT, action TEXT, entity TEXT, entity_id TEXT, detail JSONB, ip TEXT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS outbox (id SERIAL PRIMARY KEY, channel TEXT, to_addr TEXT, template TEXT, body TEXT, status TEXT DEFAULT 'queued', error TEXT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INT DEFAULT 0);

-- ===== v2 (client feedback) =====
ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm JSONB DEFAULT '{}';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS page_url TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS referrer TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS terms TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS delivery_terms TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS priority TEXT DEFAULT 'normal';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS sla_due TIMESTAMPTZ;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS device JSONB DEFAULT '{}';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS estimate NUMERIC DEFAULT 0;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS parent_job_id INT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS history JSONB DEFAULT '[]';
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('installation','service','preventive','carry_in'));
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_status_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_status_check CHECK (status IN ('open','assigned','on_the_way','in_progress','completed','closed','cancelled','received','diagnosing','awaiting_approval','repairing','ready','delivered'));
CREATE TABLE IF NOT EXISTS job_parts (
  id SERIAL PRIMARY KEY, job_id INT REFERENCES jobs(id) ON DELETE CASCADE, product_id INT REFERENCES products(id),
  description TEXT, qty NUMERIC DEFAULT 1, rate NUMERIC DEFAULT 0, serial TEXT, chargeable BOOLEAN DEFAULT TRUE,
  user_id INT REFERENCES users(id), created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS locations (
  id BIGSERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, lat DOUBLE PRECISION, lng DOUBLE PRECISION,
  accuracy NUMERIC, kind TEXT DEFAULT 'ping', note TEXT, at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS loc_user_at ON locations(user_id, at DESC);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS out_location TEXT;
CREATE TABLE IF NOT EXISTS click_events (id BIGSERIAL PRIMARY KEY, kind TEXT, page TEXT, product_id INT, utm JSONB DEFAULT '{}', created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS customer_sites (id SERIAL PRIMARY KEY, customer_id INT REFERENCES customers(id) ON DELETE CASCADE, name TEXT, address TEXT, city TEXT, contact TEXT, phone TEXT, created_at TIMESTAMPTZ DEFAULT now());
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS site_id INT;
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS escalated BOOLEAN DEFAULT FALSE;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS escalated BOOLEAN DEFAULT FALSE;

-- ===== v3: client feedback round 2 =====
ALTER TABLE categories ADD COLUMN IF NOT EXISTS code TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS intro TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS banner_id INT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS video_id INT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS video_url TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS subtype_codes JSONB DEFAULT '{}';
ALTER TABLE categories ADD COLUMN IF NOT EXISTS image_id INT;
ALTER TABLE brands ADD COLUMN IF NOT EXISTS slug TEXT;
ALTER TABLE brands ADD COLUMN IF NOT EXISTS about TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS dealer_price NUMERIC DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS datasheet_id INT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS feature_code TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS unit TEXT DEFAULT 'Nos';
ALTER TABLE banners ADD COLUMN IF NOT EXISTS video_id INT;
ALTER TABLE banners ADD COLUMN IF NOT EXISTS video_url TEXT;
ALTER TABLE banners ADD COLUMN IF NOT EXISTS category_id INT;
ALTER TABLE banners ADD COLUMN IF NOT EXISTS mobile_image_id INT;
ALTER TABLE banners ADD COLUMN IF NOT EXISTS button TEXT;

CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY, author TEXT NOT NULL, rating INT DEFAULT 5, text TEXT, review_date TEXT, photo_url TEXT,
  source TEXT DEFAULT 'google', ext_id TEXT UNIQUE, show BOOLEAN DEFAULT TRUE, sort INT DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dealers (
  id SERIAL PRIMARY KEY, firm TEXT NOT NULL, name TEXT, phone TEXT, email TEXT UNIQUE, password_hash TEXT NOT NULL,
  gstin TEXT, city TEXT, address TEXT, status TEXT DEFAULT 'pending' CHECK (status IN ('pending','approved','blocked')),
  customer_id INT REFERENCES customers(id), payment_terms TEXT DEFAULT '100% advance', notes TEXT,
  last_login TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS dealer_id INT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS dealer_id INT;

-- Company (party) master + locations
ALTER TABLE customers ADD COLUMN IF NOT EXISTS contact_person TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS pincode TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS tally_name TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS ledger_group TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS pan TEXT;
ALTER TABLE customer_sites ADD COLUMN IF NOT EXISTS gstin TEXT;
ALTER TABLE customer_sites ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE customer_sites ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE customer_sites ADD COLUMN IF NOT EXISTS is_billing BOOLEAN DEFAULT FALSE;

ALTER TABLE quotations ADD COLUMN IF NOT EXISTS site_id INT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS party_address TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS reference TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS contact_person TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS contact_phone TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS subject TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS doc_type TEXT DEFAULT 'tax_invoice';
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS supply_type TEXT DEFAULT 'goods';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS site_id INT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS reference TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS contact_person TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS doc_type TEXT DEFAULT 'tax_invoice';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supply_type TEXT DEFAULT 'goods';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS site_id INT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS reference TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tally_synced_at TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tally_error TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS tally_synced_at TIMESTAMPTZ;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS tally_error TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS site_id INT;

-- Technician job time tracking
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS travel_started_at TIMESTAMPTZ;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS work_started_at TIMESTAMPTZ;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS work_ended_at TIMESTAMPTZ;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS work_minutes INT;
CREATE OR REPLACE FUNCTION itp_job_time() RETURNS trigger AS $fn$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'on_the_way' AND NEW.travel_started_at IS NULL THEN NEW.travel_started_at := now(); END IF;
    IF NEW.status IN ('in_progress','diagnosing','repairing') AND NEW.work_started_at IS NULL THEN NEW.work_started_at := now(); END IF;
    IF NEW.status IN ('completed','ready','delivered','closed') AND NEW.work_ended_at IS NULL THEN
      IF NEW.work_started_at IS NULL THEN NEW.work_started_at := coalesce(NEW.travel_started_at, now()); END IF;
      NEW.work_ended_at := now();
      NEW.work_minutes := GREATEST(1, ceil(extract(epoch FROM now() - NEW.work_started_at) / 60))::int;
    END IF;
  END IF;
  RETURN NEW;
END $fn$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS itp_job_time_t ON jobs;
CREATE TRIGGER itp_job_time_t BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION itp_job_time();
-- v3.1 SKU standard (ITP-CAT-BRAND-0001)
ALTER TABLE brands ADD COLUMN IF NOT EXISTS code TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS sku_cat TEXT;
-- v3.2 testimonials (client references), stored with reviews (source='testimonial')
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS company TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS designation TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS photo_id INT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS logo_id INT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS video_url TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS project TEXT;
-- v3.3 private media (staff ID proofs etc. never public)
ALTER TABLE media ADD COLUMN IF NOT EXISTS private BOOLEAN DEFAULT FALSE;
ALTER TABLE media ADD COLUMN IF NOT EXISTS width INT;
ALTER TABLE media ADD COLUMN IF NOT EXISTS height INT;
-- v3.3 third-party product links [{label,url,show}]
ALTER TABLE products ADD COLUMN IF NOT EXISTS links JSONB DEFAULT '[]';
-- v3.3 quotation improvements
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS price_mode TEXT DEFAULT 'exclusive';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS is_master BOOLEAN DEFAULT TRUE;
CREATE TABLE IF NOT EXISTS quote_lines (
  id SERIAL PRIMARY KEY, description TEXT NOT NULL, rate NUMERIC DEFAULT 0, gst_rate NUMERIC DEFAULT 18, hsn TEXT,
  uses INT DEFAULT 1, last_used TIMESTAMPTZ DEFAULT now(), created_by INT
);
CREATE UNIQUE INDEX IF NOT EXISTS quote_lines_desc ON quote_lines (lower(description));
ALTER TABLE quote_templates ADD COLUMN IF NOT EXISTS terms TEXT;
ALTER TABLE quote_templates ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE quote_templates ADD COLUMN IF NOT EXISTS created_by INT;
ALTER TABLE quote_templates ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
-- v3.3 staff: geofenced attendance, field approval, HR records, policy, leave
CREATE TABLE IF NOT EXISTS office_locations (id SERIAL PRIMARY KEY, name TEXT NOT NULL, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, radius_m INT DEFAULT 150, active BOOLEAN DEFAULT TRUE);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'present';
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS mode TEXT DEFAULT 'office';
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS office_id INT;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS distance_m INT;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS decided_by INT;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS decision_note TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_id INT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS designation TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS dob DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS joining_date DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS emergency_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS emergency_phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS blood_group TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS hr_notes TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS field_staff BOOLEAN DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS staff_docs (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, kind TEXT, title TEXT, media_id INT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS staff_refs (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, name TEXT, relation TEXT, phone TEXT, note TEXT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS policy_acceptances (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, version INT, accepted_at TIMESTAMPTZ DEFAULT now(), ip TEXT, UNIQUE(user_id, version));
CREATE TABLE IF NOT EXISTS leaves (
  id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, from_date DATE NOT NULL, to_date DATE NOT NULL,
  type TEXT DEFAULT 'casual', half_day BOOLEAN DEFAULT FALSE, reason TEXT, status TEXT DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by INT, decided_at TIMESTAMPTZ, decision_note TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
-- v3.3 multiple websites connected to the CRM
CREATE TABLE IF NOT EXISTS connected_sites (id SERIAL PRIMARY KEY, name TEXT NOT NULL, domain TEXT, api_key TEXT UNIQUE NOT NULL, active BOOLEAN DEFAULT TRUE, thank_you_url TEXT, last_lead_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now());
ALTER TABLE leads ADD COLUMN IF NOT EXISTS site_key_id INT;
-- dealers can be rejected
ALTER TABLE dealers DROP CONSTRAINT IF EXISTS dealers_status_check;
ALTER TABLE dealers ADD CONSTRAINT dealers_status_check CHECK (status IN ('pending','approved','rejected','blocked'));
-- v3.4 push notifications (browser / phone)
CREATE TABLE IF NOT EXISTS push_subs (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, endpoint TEXT UNIQUE NOT NULL, p256dh TEXT, auth TEXT, ua TEXT, created_at TIMESTAMPTZ DEFAULT now());
-- quotation attachments (datasheets, product photos, brochures) sent along with the quotation
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]';
-- products shown in more places: extra categories, solution sectors, projects
CREATE TABLE IF NOT EXISTS product_maps (product_id INT REFERENCES products(id) ON DELETE CASCADE, kind TEXT NOT NULL, ref TEXT NOT NULL, sort INT DEFAULT 0, PRIMARY KEY (product_id, kind, ref));
CREATE INDEX IF NOT EXISTS product_maps_ref ON product_maps(kind, ref);
-- v3.5 unit of measurement on quotation / order lines
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS unit TEXT;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS unit TEXT;
-- v3.5 WhatsApp quick replies & follow-up message templates; follow-up outcomes
CREATE TABLE IF NOT EXISTS msg_templates (id SERIAL PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'quick', title TEXT NOT NULL, body TEXT NOT NULL, active BOOLEAN DEFAULT TRUE, sort INT DEFAULT 0, created_by INT, created_at TIMESTAMPTZ DEFAULT now());
ALTER TABLE followups ADD COLUMN IF NOT EXISTS outcome TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS result TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS done_by INT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
-- v3.5 marketing: tracked social links, email campaigns, unsubscribes
CREATE TABLE IF NOT EXISTS mk_links (id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, title TEXT, target TEXT NOT NULL, platform TEXT NOT NULL, campaign TEXT, clicks INT DEFAULT 0, created_by INT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS mk_campaigns (id SERIAL PRIMARY KEY, subject TEXT NOT NULL, body TEXT NOT NULL, button_label TEXT, button_url TEXT, audience JSONB DEFAULT '{}', status TEXT DEFAULT 'draft', total INT DEFAULT 0, sent INT DEFAULT 0, failed INT DEFAULT 0, created_by INT, created_at TIMESTAMPTZ DEFAULT now(), sent_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS mk_unsubs (email TEXT PRIMARY KEY, at TIMESTAMPTZ DEFAULT now());
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS lost_reason TEXT;
