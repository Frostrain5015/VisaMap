CREATE TABLE vm_city_visit (
 account_id uuid NOT NULL,
 stay_id text NOT NULL,
 city_id text NOT NULL,
 name text NOT NULL,
 english text NOT NULL,
 country_id text NOT NULL CHECK (country_id ~ '^[A-Z]{2}$'),
 longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
 latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
 ordinal integer NOT NULL CHECK (ordinal >= 0),
 PRIMARY KEY (account_id, stay_id, city_id),
 FOREIGN KEY (account_id, stay_id) REFERENCES vm_travel_history(account_id,id) ON DELETE CASCADE
);
CREATE INDEX vm_city_visit_owner_city ON vm_city_visit(account_id,city_id);
