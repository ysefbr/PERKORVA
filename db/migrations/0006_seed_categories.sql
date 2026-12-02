-- 0006_seed_categories (plan §1.3). Reference DATA, editable later by platform admins (A-15).
-- Content (names, prices, templates) is example seed pending category content review (EXT-14).
-- Prices in TND millimes.

insert into business_categories (code, name, description, icon_key, default_unit_label_singular, default_unit_label_plural, capabilities, sort_order) values
  ('barbershop',
   '{"fr":"Barbier","ar":"حلاق","en":"Barbershop"}',
   '{"fr":"Coupes et soins de barbe","ar":"قص الشعر والعناية باللحية","en":"Haircuts and beard care"}',
   'scissors', '{"fr":"visite","ar":"زيارة","en":"visit"}', '{"fr":"visites","ar":"زيارات","en":"visits"}', '{}', 10),
  ('hair_beauty_salon',
   '{"fr":"Salon de coiffure et beauté","ar":"صالون تجميل وتصفيف","en":"Hair & beauty salon"}',
   '{"fr":"Coiffure, couleur et soins","ar":"تصفيف وتلوين وعناية","en":"Styling, colour and treatments"}',
   'sparkles', '{"fr":"visite","ar":"زيارة","en":"visit"}', '{"fr":"visites","ar":"زيارات","en":"visits"}', '{}', 20),
  ('nail_studio',
   '{"fr":"Onglerie","ar":"صالون أظافر","en":"Nail studio"}',
   '{"fr":"Manucure, pédicure et gel","ar":"مانيكير وباديكير وجل","en":"Manicure, pedicure and gel"}',
   'hand', '{"fr":"visite","ar":"زيارة","en":"visit"}', '{"fr":"visites","ar":"زيارات","en":"visits"}', '{}', 30),
  ('spa_wellness',
   '{"fr":"Spa et bien-être","ar":"سبا وعافية","en":"Spa & wellness"}',
   '{"fr":"Hammam, soins du visage et du corps","ar":"حمام وعناية بالوجه والجسم","en":"Hammam, facial and body care"}',
   'flower', '{"fr":"point","ar":"نقطة","en":"point"}', '{"fr":"points","ar":"نقاط","en":"points"}', '{}', 40),
  ('massage_center',
   '{"fr":"Centre de massage","ar":"مركز تدليك","en":"Massage center"}',
   '{"fr":"Massages et relaxation","ar":"تدليك واسترخاء","en":"Massage and relaxation"}',
   'heart-handshake', '{"fr":"séance","ar":"جلسة","en":"session"}', '{"fr":"séances","ar":"جلسات","en":"sessions"}', '{}', 50),
  ('car_wash_detailing',
   '{"fr":"Lavage et esthétique auto","ar":"غسيل وتلميع السيارات","en":"Car wash & detailing"}',
   '{"fr":"Lavage extérieur, complet et detailing","ar":"غسيل خارجي وكامل وتلميع","en":"Exterior, full wash and detailing"}',
   'car', '{"fr":"lavage","ar":"غسلة","en":"wash"}', '{"fr":"lavages","ar":"غسلات","en":"washes"}',
   '{service_attributes}', 60),
  ('fitness_studio',
   '{"fr":"Studio de fitness","ar":"استوديو لياقة","en":"Fitness studio"}',
   '{"fr":"Cours et coaching","ar":"حصص وتدريب","en":"Classes and coaching"}',
   'dumbbell', '{"fr":"passage","ar":"حضور","en":"check-in"}', '{"fr":"passages","ar":"حضور","en":"check-ins"}', '{}', 70),
  ('other',
   '{"fr":"Autre activité de service","ar":"نشاط خدمات آخر","en":"Other service business"}',
   '{"fr":"Toute entreprise de services","ar":"أي نشاط خدمات","en":"Any service business"}',
   'store', '{"fr":"visite","ar":"زيارة","en":"visit"}', '{"fr":"visites","ar":"زيارات","en":"visits"}', '{}', 99);

-- ── Service templates ──
insert into category_service_templates (category_id, name, price_type, default_price_minor, default_duration_minutes, sort_order)
select c.id, t.name::jsonb, t.price_type, t.price, t.duration, t.sort
from business_categories c
join (values
  ('barbershop', '{"fr":"Coupe","ar":"قصة شعر","en":"Haircut"}', 'fixed', 15000, 30, 1),
  ('barbershop', '{"fr":"Taille de barbe","ar":"تشذيب اللحية","en":"Beard trim"}', 'fixed', 8000, 15, 2),
  ('barbershop', '{"fr":"Coupe + barbe","ar":"قص الشعر واللحية","en":"Haircut + beard"}', 'fixed', 20000, 45, 3),
  ('barbershop', '{"fr":"Coupe enfant","ar":"قصة شعر للأطفال","en":"Kids'' haircut"}', 'fixed', 10000, 20, 4),
  ('hair_beauty_salon', '{"fr":"Coupe et brushing","ar":"قص وتجفيف","en":"Cut & blow-dry"}', 'from', 35000, 60, 1),
  ('hair_beauty_salon', '{"fr":"Coloration","ar":"صبغ الشعر","en":"Colour"}', 'from', 80000, 120, 2),
  ('hair_beauty_salon', '{"fr":"Soin capillaire","ar":"علاج الشعر","en":"Hair treatment"}', 'from', 50000, 60, 3),
  ('nail_studio', '{"fr":"Manucure","ar":"مانيكير","en":"Manicure"}', 'fixed', 25000, 45, 1),
  ('nail_studio', '{"fr":"Pédicure","ar":"باديكير","en":"Pedicure"}', 'fixed', 30000, 60, 2),
  ('nail_studio', '{"fr":"Pose de gel","ar":"طلاء جل","en":"Gel polish"}', 'fixed', 40000, 60, 3),
  ('spa_wellness', '{"fr":"Hammam","ar":"حمام","en":"Hammam"}', 'fixed', 30000, 60, 1),
  ('spa_wellness', '{"fr":"Soin du visage","ar":"عناية بالوجه","en":"Facial"}', 'from', 60000, 60, 2),
  ('spa_wellness', '{"fr":"Soin du corps","ar":"عناية بالجسم","en":"Body treatment"}', 'from', 90000, 90, 3),
  ('massage_center', '{"fr":"Massage 30 min","ar":"تدليك 30 دقيقة","en":"30-min massage"}', 'fixed', 50000, 30, 1),
  ('massage_center', '{"fr":"Massage 60 min","ar":"تدليك 60 دقيقة","en":"60-min massage"}', 'fixed', 90000, 60, 2),
  ('car_wash_detailing', '{"fr":"Lavage extérieur","ar":"غسيل خارجي","en":"Exterior wash"}', 'fixed', 10000, null, 1),
  ('car_wash_detailing', '{"fr":"Lavage complet","ar":"غسيل كامل","en":"Full wash"}', 'fixed', 20000, null, 2),
  ('car_wash_detailing', '{"fr":"Detailing","ar":"تلميع شامل","en":"Detailing"}', 'variable', null, null, 3),
  ('fitness_studio', '{"fr":"Cours à l''unité","ar":"حصة فردية","en":"Drop-in class"}', 'fixed', 15000, 60, 1),
  ('fitness_studio', '{"fr":"Séance de coaching","ar":"حصة تدريب شخصي","en":"Personal training session"}', 'fixed', 60000, 60, 2)
) as t(code, name, price_type, price, duration, sort) on t.code = c.code;

-- ── Default loyalty templates (one per category) ──
with svc as (
  select c.code, s.id, s.name->>'en' as en
  from category_service_templates s join business_categories c on c.id = s.category_id
)
insert into category_loyalty_templates
  (category_id, code, is_default, name, earning_model, points_per_visit, amount_unit_minor, points_per_amount_unit,
   max_points_per_visit, required_points, reward_type, reward_name, reward_service_template_id, reward_discount_bp,
   reward_amount_minor, reward_validity_days, min_minutes_between_visits, sort_order)
select c.id, t.code, true, t.name::jsonb, t.model, t.ppv, t.unit, t.ppu, t.cap, t.required, t.reward_type,
       t.reward_name::jsonb, (select id from svc where svc.code = c.code and svc.en = t.reward_service),
       t.bp, t.amount, t.validity, t.cooldown, 1
from business_categories c
join (values
  ('barbershop', 'stamp_card', '{"fr":"Carte à tampons","ar":"بطاقة الأختام","en":"Stamp card"}',
   'per_visit', 1, null::bigint, null::int, null::int, 10, 'free_service',
   '{"fr":"Coupe offerte","ar":"قصة شعر مجانية","en":"Free haircut"}', 'Haircut', null::int, null::bigint, 90, 240),
  ('hair_beauty_salon', 'stamp_card', '{"fr":"Carte à tampons","ar":"بطاقة الأختام","en":"Stamp card"}',
   'per_visit', 1, null, null, null, 5, 'discount_percent',
   '{"fr":"20 % de réduction","ar":"خصم 20٪","en":"20% off"}', null, 2000, null, 90, 240),
  ('nail_studio', 'stamp_card', '{"fr":"Carte à tampons","ar":"بطاقة الأختام","en":"Stamp card"}',
   'per_visit', 1, null, null, null, 8, 'free_service',
   '{"fr":"Manucure offerte","ar":"مانيكير مجاني","en":"Free manicure"}', 'Manicure', null, null, 90, 240),
  ('spa_wellness', 'spend_and_save', '{"fr":"Cumulez en dépensant","ar":"اجمع النقاط عند الإنفاق","en":"Spend & save"}',
   'per_amount', null, 1000, 1, 2000, 200, 'discount_amount',
   '{"fr":"20 TND de réduction","ar":"خصم 20 دينار","en":"20 TND off"}', null, null, 20000, 120, 0),
  ('massage_center', 'stamp_card', '{"fr":"Carte à tampons","ar":"بطاقة الأختام","en":"Stamp card"}',
   'per_visit', 1, null, null, null, 6, 'free_service',
   '{"fr":"Massage 30 min offert","ar":"تدليك 30 دقيقة مجاني","en":"Free 30-min massage"}', '30-min massage', null, null, 90, 240),
  ('car_wash_detailing', 'stamp_card', '{"fr":"Carte à tampons","ar":"بطاقة الأختام","en":"Stamp card"}',
   'per_visit', 1, null, null, null, 8, 'free_service',
   '{"fr":"Lavage extérieur offert","ar":"غسيل خارجي مجاني","en":"Free exterior wash"}', 'Exterior wash', null, null, 60, 120),
  ('fitness_studio', 'stamp_card', '{"fr":"Carte à tampons","ar":"بطاقة الأختام","en":"Stamp card"}',
   'per_visit', 1, null, null, null, 10, 'free_service',
   '{"fr":"Cours offert","ar":"حصة مجانية","en":"Free drop-in class"}', 'Drop-in class', null, null, 60, 720),
  ('other', 'stamp_card', '{"fr":"Carte à tampons","ar":"بطاقة الأختام","en":"Stamp card"}',
   'per_visit', 1, null, null, null, 10, 'custom',
   '{"fr":"Récompense fidélité","ar":"مكافأة الولاء","en":"Loyalty reward"}', null, null, null, null, 0)
) as t(code_cat, code, name, model, ppv, unit, ppu, cap, required, reward_type, reward_name, reward_service, bp, amount, validity, cooldown)
  on t.code_cat = c.code;

-- ── Typed service attribute (car wash): vehicle class ──
insert into service_attribute_definitions (category_id, key, label, data_type, enum_options, is_required, sort_order)
select c.id, 'vehicle_class',
       '{"fr":"Catégorie de véhicule","ar":"فئة المركبة","en":"Vehicle class"}', 'enum',
       '[{"value":"compact","label":{"fr":"Citadine","ar":"صغيرة","en":"Compact"}},
         {"value":"sedan","label":{"fr":"Berline","ar":"سيدان","en":"Sedan"}},
         {"value":"suv","label":{"fr":"SUV","ar":"رباعية الدفع","en":"SUV"}},
         {"value":"van","label":{"fr":"Utilitaire","ar":"شاحنة صغيرة","en":"Van"}}]',
       false, 1
from business_categories c where c.code = 'car_wash_detailing';
