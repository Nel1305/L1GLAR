CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  banned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  auth_id TEXT UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT,
  bio TEXT,
  shop_open INTEGER NOT NULL DEFAULT 1,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  blocked_reason TEXT,
  billing_period TEXT NOT NULL DEFAULT 'monthly',
  filiere TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  verified_at TEXT,
  verification_status TEXT NOT NULL DEFAULT 'none',
  verif_deadline TEXT,
  verif_submitted_at TEXT,
  wa_notifications INTEGER NOT NULL DEFAULT 1,
  wa_templates TEXT,
  shop_style TEXT,
  ticket_style TEXT,
  shop_logo TEXT,
  shop_banner TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  auth_id TEXT UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT 'Admin',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  emoji TEXT DEFAULT 'bag',
  color TEXT DEFAULT '#404040',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS filieres (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_name TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'other',
  price REAL NOT NULL DEFAULT 0 CHECK (price >= 0),
  emoji TEXT DEFAULT 'bag',
  photo_url TEXT,
  rating REAL NOT NULL DEFAULT 0,
  votes INTEGER NOT NULL DEFAULT 0,
  available INTEGER NOT NULL DEFAULT 1,
  track_stock INTEGER NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  show_stock INTEGER NOT NULL DEFAULT 1,
  options TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  seller_name TEXT,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT,
  buyer_phone TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  total REAL NOT NULL DEFAULT 0,
  notes TEXT,
  item_note TEXT,
  item_options TEXT NOT NULL DEFAULT '[]',
  unit_price REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','done','cancel')),
  delivery_date TEXT,
  delivery_time TEXT,
  delivery_type TEXT DEFAULT 'campus',
  delivery_address TEXT,
  delivery_lat REAL,
  delivery_lng REAL,
  delivery_place_name TEXT,
  buyer_classe TEXT,
  buyer_filiere TEXT,
  order_group TEXT,
  receipt_code TEXT UNIQUE,
  wa_opt_in INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
  product_name TEXT,
  seller_name TEXT,
  reviewer_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  text TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
  seller_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  buyer_name TEXT,
  buyer_phone TEXT,
  product_name TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  seller_response TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  responded_at TEXT
);

CREATE TABLE IF NOT EXISTS commissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  seller_name TEXT NOT NULL,
  period_type TEXT DEFAULT 'monthly',
  period_label TEXT NOT NULL,
  period_start TEXT,
  period_end TEXT,
  due_date TEXT,
  revenue REAL DEFAULT 0,
  rate REAL DEFAULT 0,
  amount_due REAL DEFAULT 0,
  amount_paid REAL DEFAULT 0,
  status TEXT DEFAULT 'pending',
  note TEXT,
  paid_at TEXT,
  wa_sent_at TEXT,
  bill_token TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(12)))),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL,
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('seller','admin')),
  receiver_id INTEGER,
  receiver_role TEXT,
  content TEXT NOT NULL,
  is_general INTEGER NOT NULL DEFAULT 0,
  is_plain INTEGER NOT NULL DEFAULT 1,
  read_by TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS seller_connections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_a_id INTEGER NOT NULL,
  seller_a_name TEXT NOT NULL,
  seller_b_id INTEGER NOT NULL,
  seller_b_name TEXT NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 1,
  last_contact TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (seller_a_id, seller_b_id)
);

CREATE TABLE IF NOT EXISTS promo_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  duration_days INTEGER NOT NULL,
  price REAL NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS promotions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
  seller_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  seller_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  plan_id INTEGER REFERENCES promo_plans(id) ON DELETE SET NULL,
  plan_label TEXT,
  duration_days INTEGER NOT NULL,
  price REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  starts_at TEXT,
  ends_at TEXT,
  admin_note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS seller_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  seller_name TEXT NOT NULL,
  reporter_name TEXT,
  reporter_phone TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS ad_banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  subtitle TEXT,
  image_url TEXT,
  link_url TEXT,
  bg_color TEXT DEFAULT '#1a7a4a',
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_type TEXT NOT NULL CHECK (recipient_type IN ('seller','admin','buyer')),
  recipient_id INTEGER,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  related_id INTEGER,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS seller_verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id_type TEXT NOT NULL CHECK (id_type IN ('cni','passeport','carte_etudiant','permis')),
  id_doc_path TEXT NOT NULL,
  selfie_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  admin_note TEXT,
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed_at TEXT,
  reviewed_by TEXT
);

CREATE TABLE IF NOT EXISTS wa_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  buyer_phone TEXT NOT NULL,
  buyer_name TEXT,
  peer TEXT NOT NULL DEFAULT 'buyer',
  direction TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  template TEXT,
  body TEXT NOT NULL DEFAULT '',
  wa_id TEXT,
  status TEXT NOT NULL DEFAULT 'sent',
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_products_seller_id ON products (seller_id);

CREATE INDEX IF NOT EXISTS idx_orders_seller_id ON orders (seller_id);

CREATE INDEX IF NOT EXISTS idx_orders_buyer_phone ON orders (buyer_phone);

CREATE INDEX IF NOT EXISTS idx_orders_order_group ON orders (order_group);

CREATE INDEX IF NOT EXISTS idx_reviews_product_id ON reviews (product_id);

CREATE INDEX IF NOT EXISTS idx_messages_receiver_id ON messages (receiver_id);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_type ON notifications (recipient_type, recipient_id);

CREATE INDEX IF NOT EXISTS idx_sessions_account_id ON sessions (account_id);

CREATE INDEX IF NOT EXISTS idx_rate_limits_key ON rate_limits (key, at);

INSERT OR IGNORE INTO categories (slug,label,emoji,color,sort_order) VALUES ('food','Nourriture','food','#3de8a0',1),('drink','Boissons','drink','#8a8a85',2),('other','Autres','sparkle','#9b6dff',3);

INSERT OR IGNORE INTO settings (key,value) VALUES ('commission_rate','2'),('report_threshold','3');

CREATE TABLE IF NOT EXISTS kyc_files (path TEXT PRIMARY KEY, owner TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));

CREATE TABLE IF NOT EXISTS file_links (token TEXT PRIMARY KEY, path TEXT NOT NULL, expires_at TEXT NOT NULL);

INSERT OR IGNORE INTO filieres (slug,label,sort_order) VALUES ('cim','Communication, Informatique et Multimédia (CIM) (Licence)',1),('glar','Génie Logiciel et Administration Réseaux (GLAR) (Licence)',2),('trc','Télécommunications, Réseaux et Cybersécurité (TRC) (Licence)',3),('geer','Génie Électrique et Énergies Renouvelables (GEER) (Licence)',4),('droit','Droit (Licence)',5),('fc','Finance-Comptabilité (FC) (Licence)',6),('sdg','Sciences de gestion (SDG) (Licence)',7),('lp-glar','Génie Logiciel et Administration Réseaux (GLAR) (Licence pro)',8),('lp-trc','Télécommunications, Réseaux et Cybersécurité (TRC) (Licence pro)',9),('lp-geer','Génie Électrique et Énergies Renouvelables (GEER) (Licence pro)',10),('lp-fc','Finance-Comptabilité (FC) (Licence pro)',11),('lp-sdg','Sciences de gestion (SDG) (Licence pro)',12),('lp-marketing-communication','Marketing-Communication (Licence pro)',13),('lp-banque-assurance','Banque-Assurance (Licence pro)',14),('lp-genie-logiciel-mobile','Génie logiciel et applications mobiles (Licence pro)',15),('lp-grh','Gestion des ressources humaines (Licence pro)',16),('lp-transport-logistique','Transport-Logistique (Licence pro)',17),('lp-cp-international-business','Chef de projet International Business (Licence pro)',18),('lp-management-services-reseaux','Management des services et réseaux de communication (Licence pro)',19),('m-telecom-reseaux','Télécommunications-Réseaux (Master)',20),('m-fc','Finance-Comptabilité (Master)',21),('m-ingenierie-financiere','Ingénierie financière (Master)',22),('m-compta-audit-controle','Comptabilité-Audit et Contrôle de gestion (Master)',23),('m-banque-assurance','Banque-Assurance (Master)',24),('m-grh','Gestion des ressources humaines (Master)',25),('m-management-projets-innovation','Management de projets et innovation (Master)',26),('m-cp-international-business','Chef de projet International Business (Master)',27),('m-transport-logistique','Transport-Logistique (Master)',28),('m-ssi','Sécurité des Systèmes d''Information (Master)',29),('m-genie-logiciel-reseaux','Génie logiciel et Réseaux (Master)',30),('m-informatique-multimedia','Informatique et Multimédia (Master)',31);

-- Mot de passe oublié et suivi du quota d'emails
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mail_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
