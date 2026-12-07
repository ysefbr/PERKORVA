-- 0020_payment_reports (ADR 0022): online payment switch (off until a gateway is chosen, DEC-12).
insert into platform_settings (key, value) values ('billing.gateway_enabled', 'false')
on conflict (key) do nothing;
