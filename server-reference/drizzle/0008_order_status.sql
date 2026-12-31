ALTER TABLE customer_orders ADD COLUMN status TEXT NOT NULL DEFAULT 'new';
--> statement-breakpoint
CREATE INDEX customer_order_created_v2 ON customer_orders(created_at);
--> statement-breakpoint
CREATE INDEX customer_limits_expiry_v2 ON customer_login_limits(expires_at);
--> statement-breakpoint
CREATE INDEX customer_sessions_expiry_v2 ON customer_sessions(expires_at);
