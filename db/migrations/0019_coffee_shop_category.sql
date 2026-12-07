-- 0019_coffee_shop_category (ADR 0021). Adds the coffee-shop business category with its example
-- services and default stamp-card program, following 0006_seed_categories. Prices in TND millimes.

insert into business_categories (code, name, description, icon_key, default_unit_label_singular, default_unit_label_plural, capabilities, sort_order) values
  ('coffee_shop',
   '{"fr":"Café","ar":"مقهى","en":"Coffee shop"}',
   '{"fr":"Cafés, boissons et pâtisseries","ar":"قهوة ومشروبات ومعجنات","en":"Coffee, drinks and pastries"}',
   'coffee', '{"fr":"café","ar":"قهوة","en":"coffee"}', '{"fr":"cafés","ar":"قهوات","en":"coffees"}', '{}', 80);

insert into category_service_templates (category_id, name, price_type, default_price_minor, default_duration_minutes, sort_order)
select c.id, t.name::jsonb, 'fixed', t.price, null, t.sort
from business_categories c
join (values
  ('{"fr":"Espresso","ar":"إسبريسو","en":"Espresso"}', 2500, 1),
  ('{"fr":"Cappuccino","ar":"كابتشينو","en":"Cappuccino"}', 4500, 2),
  ('{"fr":"Café filtre","ar":"قهوة مفلترة","en":"Filter coffee"}', 3500, 3),
  ('{"fr":"Thé","ar":"شاي","en":"Tea"}', 2500, 4),
  ('{"fr":"Viennoiserie","ar":"معجنات","en":"Pastry"}', 3000, 5)
) as t(name, price, sort) on true
where c.code = 'coffee_shop';

insert into category_loyalty_templates
  (category_id, code, is_default, name, earning_model, points_per_visit, required_points, reward_type, reward_name,
   reward_service_template_id, reward_validity_days, min_minutes_between_visits, sort_order)
select c.id, 'stamp_card', true, '{"fr":"Carte à tampons","ar":"بطاقة الأختام","en":"Stamp card"}', 'per_visit', 1, 9, 'free_service',
       '{"fr":"Espresso offert","ar":"إسبريسو مجاني","en":"Free espresso"}',
       (select s.id from category_service_templates s where s.category_id = c.id and s.name->>'en' = 'Espresso'),
       60, 30, 1
from business_categories c
where c.code = 'coffee_shop';
