import { z } from 'zod';
import type { Locale } from './schema.js';

/**
 * Per-category copy of the "For your business" pages (plan §P15.3: "per-category copy from EXT-15 keyed
 * by category code"; §P15.5: industry terms are allowed ONLY here). The page template stays generic: a
 * category without an entry (e.g. one added later in A-02) uses the generic `business` copy. Draft until
 * EXT-15 delivers the final texts and EXT-13 reviews the Arabic.
 *
 * Wording rules still apply (tested): rewards unlock at a threshold, nothing is "spent" from a balance,
 * no deferred feature (§1.5), no internal term. Rewards are the four real types (free service,
 * percentage or fixed discount, custom), with a validity period.
 */
const text = z.string().trim().min(1);
const item = z.strictObject({ title: text, text });
export const CategoryCopy = z.strictObject({
  /** <title> — category keyword first, then {PRODUCT}. */
  title: text,
  /** Meta description, ~120–160 characters. */
  description: text,
  heading: text,
  intro: text,
  /** Business name on the illustrated card. */
  mockBusiness: text,
  /** Three example programs: one per way to earn. */
  examples: z.array(item).length(3),
  faq: z.array(z.strictObject({ q: text, a: text })).length(2),
});
export type CategoryCopy = z.infer<typeof CategoryCopy>;

const en: Record<string, CategoryCopy> = {
  barbershop: {
    title: 'Barbershop loyalty card — {PRODUCT}',
    description: 'A digital loyalty card for barbershops: a free haircut after 8 visits, opened from a QR code with no app to install. Free trial.',
    heading: 'A loyalty card for barbershops',
    intro: 'Your regulars come back every two to four weeks. Turn that habit into loyalty: each haircut adds a stamp and the free cut unlocks by itself.',
    mockBusiness: 'Nour Barbers',
    examples: [
      { title: 'Per visit', text: 'The 9th haircut is free after 8 visits, valid for 3 months after it unlocks.' },
      { title: 'Per service', text: 'A haircut and beard trim earns more points than a quick line-up; a free beard trim at 100 points.' },
      { title: 'Per amount spent', text: 'One point per dinar declared at the counter; 20% off the next haircut at 150 points.' },
    ],
    faq: [
      { q: 'My customers book on Instagram or by phone. Is that a problem?', a: 'No. Keep taking bookings as you do today: the card only records the visit when the customer is in the chair.' },
      { q: 'Can my barbers confirm visits themselves?', a: 'Yes. Each barber gets a staff account, scans the QR code and confirms the visit; you see who confirmed what.' },
    ],
  },
  hair_beauty_salon: {
    title: 'Hair and beauty salon loyalty card — {PRODUCT}',
    description: 'A digital loyalty card for hair and beauty salons: reward colours, cuts and treatments, with no app for your clients. Free trial.',
    heading: 'A loyalty card for hair and beauty salons',
    intro: 'A colour, a blow-dry, a treatment: each service has its own value. Reward your loyal clients fairly, without paper cards lost in a handbag.',
    mockBusiness: 'Salon Yasmine',
    examples: [
      { title: 'Per visit', text: 'A free blow-dry after 6 visits, whatever the service.' },
      { title: 'Per service', text: 'A colour earns 30 points, a cut 15, a treatment 10; a free hair treatment at 120 points.' },
      { title: 'Per amount spent', text: 'One point per dinar declared; 15 dinars off the next visit at 200 points.' },
    ],
    faq: [
      { q: 'Can a reward depend on the service?', a: 'Yes. With per-service earning, a colour can count more than a blow-dry, and you set the threshold of the reward.' },
      { q: 'Do my clients need to install an app?', a: 'No. They open their card from a link or by scanning a QR code at the salon, and can add it to their home screen.' },
    ],
  },
  nail_studio: {
    title: 'Nail studio loyalty card — {PRODUCT}',
    description: 'A digital loyalty card for nail studios: a free nail art after your clients’ regular appointments, with no app to install. Free trial.',
    heading: 'A loyalty card for nail studios',
    intro: 'Gel, refills, nail art: your clients come back every few weeks. Thank them for it with a card that fills up at each appointment.',
    mockBusiness: 'Studio Lina',
    examples: [
      { title: 'Per visit', text: 'Free nail art on the 7th appointment, after 6 visits.' },
      { title: 'Per service', text: 'A full set earns more points than a refill; a free hand care at 80 points.' },
      { title: 'Per amount spent', text: 'One point per dinar declared; 10% off the next appointment at 100 points.' },
    ],
    faq: [
      { q: 'I work alone. Is it quick enough?', a: 'Yes. One scan and one tap at the end of the appointment, and the visit is recorded with the services provided.' },
      { q: 'Can I give the card my studio’s colours?', a: 'Yes, depending on your plan: your name, your colours and your reward appear on the client’s card.' },
    ],
  },
  spa_wellness: {
    title: 'Spa and wellness loyalty card — {PRODUCT}',
    description: 'A digital loyalty card for spas and wellness centres: reward regular guests with a free treatment, with no app to install. Free trial.',
    heading: 'A loyalty card for spas and wellness centres',
    intro: 'Hammam, scrub, facial: guests who come back deserve a gesture. The card keeps count for you and shows them how close the next reward is.',
    mockBusiness: 'Dar Essalem Spa',
    examples: [
      { title: 'Per visit', text: 'A free hammam session after 5 visits, valid for 6 months.' },
      { title: 'Per service', text: 'A facial earns 25 points, a scrub 15; a free scrub at 100 points.' },
      { title: 'Per amount spent', text: 'One point per dinar declared; 20 dinars off the next treatment at 250 points.' },
    ],
    faq: [
      { q: 'Can the reward expire?', a: 'Yes, if you want: you set how long a reward stays valid once it unlocks, from a few days to two years.' },
      { q: 'Do I have to change my booking system?', a: 'No. {PRODUCT} only handles loyalty; your bookings and payments stay as they are.' },
    ],
  },
  massage_center: {
    title: 'Massage center loyalty card — {PRODUCT}',
    description: 'A digital loyalty card for massage centres: a free massage after regular sessions, opened from a QR code without an app. Free trial.',
    heading: 'A loyalty card for massage centres',
    intro: 'Regular sessions are what keep a massage centre running. Make them rewarding: every session counts towards a free one.',
    mockBusiness: 'Centre Rayhane',
    examples: [
      { title: 'Per visit', text: 'A free 30-minute massage after 8 sessions.' },
      { title: 'Per service', text: 'A 60-minute massage earns twice the points of a 30-minute one; a free session at 100 points.' },
      { title: 'Per amount spent', text: 'One point per dinar declared; 15% off the next session at 200 points.' },
    ],
    faq: [
      { q: 'Several therapists work here. Can each one confirm visits?', a: 'Yes. Give each therapist a staff account; the owner sees every confirmation and can review declared amounts.' },
      { q: 'What do clients see?', a: 'Their card with your name, the sessions counted, how many remain before the reward and the QR code to show.' },
    ],
  },
  car_wash_detailing: {
    title: 'Car wash and detailing loyalty card — {PRODUCT}',
    description: 'A digital loyalty card for car washes and detailing: a free wash after 9 visits, confirmed in one scan at the station. Free trial.',
    heading: 'A loyalty card for car washes and detailing',
    intro: 'Drivers often wash wherever is closest. Give them a reason to come back to you: every wash brings them closer to a free one.',
    mockBusiness: 'Clean Auto Sfax',
    examples: [
      { title: 'Per visit', text: 'The 10th wash is free after 9 visits.' },
      { title: 'Per service', text: 'Interior detailing earns more points than an exterior wash; a free interior clean at 150 points.' },
      { title: 'Per amount spent', text: 'One point per dinar declared; 10 dinars off the next detailing at 120 points.' },
    ],
    faq: [
      { q: 'Does the card follow the customer or the car?', a: 'The customer: the card is on their phone, whichever car they bring.' },
      { q: 'My staff work outside. Does scanning still work?', a: 'Yes. Staff scan the QR code with a phone; the customer’s card also opens without a connection.' },
    ],
  },
  fitness_studio: {
    title: 'Fitness studio loyalty card — {PRODUCT}',
    description: 'A digital loyalty card for fitness studios: reward attendance with a free class after regular check-ins, with no app to install. Free trial.',
    heading: 'A loyalty card for fitness studios',
    intro: 'Coming back is the hardest part of training. Reward attendance: each class or session adds to the card, and the reward shows progress.',
    mockBusiness: 'Studio Move',
    examples: [
      { title: 'Per visit', text: 'A free class after 10 check-ins, valid for 2 months.' },
      { title: 'Per service', text: 'A personal training session earns more points than a group class; a free group class at 100 points.' },
      { title: 'Per amount spent', text: 'One point per dinar declared; 10% off the next personal session at 200 points.' },
    ],
    faq: [
      { q: 'Can I limit check-ins to one per day?', a: 'Yes. A minimum delay between two visits prevents a visit from being counted twice by mistake.' },
      { q: 'Is it a membership or access-control system?', a: 'No. {PRODUCT} is a loyalty card only: keep your current subscriptions and door access as they are.' },
    ],
  },
  coffee_shop: {
    title: 'Coffee shop loyalty card — {PRODUCT}',
    description: 'A digital loyalty card for coffee shops: a free espresso after 9 coffees, opened from a QR code at the counter, with no app to install. Free trial.',
    heading: 'A loyalty card for coffee shops',
    intro: 'Your regulars stop by every morning. Turn that habit into a reward: each coffee adds a stamp, and the free espresso unlocks on its own.',
    mockBusiness: 'Café Sidi',
    examples: [
      { title: 'Per visit', text: 'A free espresso after 9 coffees, valid for 2 months.' },
      { title: 'Per service', text: 'A cappuccino earns more points than a tea; a free pastry at 60 points.' },
      { title: 'Per amount spent', text: 'One point per dinar declared at the till; 5 dinars off at 100 points.' },
    ],
    faq: [
      { q: 'The counter gets busy at rush hour. Is recording a visit quick?', a: 'Yes. Scan the customer’s QR code and confirm: it takes a few seconds, and a minimum delay stops the same visit counting twice.' },
      { q: 'Does it replace my till?', a: 'No. Keep your till and payment tools as they are: {PRODUCT} only records visits and rewards.' },
    ],
  },
  other: {
    title: 'Loyalty card for service businesses — {PRODUCT}',
    description: 'A digital loyalty card for any service business with regular customers: dry cleaners, tailors, pet groomers, photographers. Free trial.',
    heading: 'A loyalty card for your service business',
    intro: 'Dry cleaner, tailor, pet groomer, photo studio: if your customers come back, {PRODUCT} can reward them. Start from a blank program and shape it.',
    mockBusiness: 'Pressing El Amen',
    examples: [
      { title: 'Per visit', text: 'A free service after 8 visits, whatever your trade.' },
      { title: 'Per service', text: 'Each service earns its own points; you choose the threshold and the reward.' },
      { title: 'Per amount spent', text: 'One point per dinar declared; a fixed discount or a custom gift at the threshold you set.' },
    ],
    faq: [
      { q: 'My trade is not in the list. Can I still use {PRODUCT}?', a: 'Yes. Choose this business type: you start with a blank program and add your own services and reward.' },
      { q: 'What reward can I offer?', a: 'A free service, a percentage or fixed discount, or a custom reward you describe in your own words.' },
    ],
  },
};

const fr: Record<string, CategoryCopy> = {
  barbershop: {
    title: 'Carte de fidélité pour barbier — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour barbiers : une coupe offerte après 8 passages, ouverte depuis un QR code, sans application. Essai gratuit.',
    heading: 'Une carte de fidélité pour les barbiers',
    intro: 'Vos habitués reviennent toutes les deux à quatre semaines. Récompensez cette habitude : chaque coupe ajoute un tampon et la coupe offerte se débloque toute seule.',
    mockBusiness: 'Barbier Nour',
    examples: [
      { title: 'Par passage', text: 'La 9e coupe offerte après 8 passages, valable 3 mois après son déblocage.' },
      { title: 'Par prestation', text: 'Coupe + barbe rapporte plus de points qu’un simple contour ; une taille de barbe offerte à 100 points.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré au comptoir ; 20 % de remise sur la prochaine coupe à 150 points.' },
    ],
    faq: [
      { q: 'Mes clients réservent sur Instagram ou par téléphone. Est-ce un problème ?', a: 'Non. Gardez vos réservations comme aujourd’hui : la carte enregistre seulement la visite quand le client est dans le fauteuil.' },
      { q: 'Mes barbiers peuvent-ils valider les passages eux-mêmes ?', a: 'Oui. Chaque barbier a un compte d’équipe, scanne le QR code et confirme la visite ; vous voyez qui a confirmé quoi.' },
    ],
  },
  hair_beauty_salon: {
    title: 'Carte de fidélité pour salon de coiffure et beauté — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour salons de coiffure et de beauté : récompensez couleurs, coupes et soins, sans application. Essai gratuit.',
    heading: 'Une carte de fidélité pour les salons de coiffure et de beauté',
    intro: 'Une couleur, un brushing, un soin : chaque prestation a sa valeur. Récompensez vos clientes fidèles avec justesse, sans carte papier perdue au fond du sac.',
    mockBusiness: 'Salon Yasmine',
    examples: [
      { title: 'Par passage', text: 'Un brushing offert après 6 passages, quelle que soit la prestation.' },
      { title: 'Par prestation', text: 'Une couleur rapporte 30 points, une coupe 15, un soin 10 ; un soin offert à 120 points.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré ; 15 dinars de remise sur la prochaine visite à 200 points.' },
    ],
    faq: [
      { q: 'La récompense peut-elle dépendre de la prestation ?', a: 'Oui. Avec le calcul par prestation, une couleur compte plus qu’un brushing, et vous fixez le seuil de la récompense.' },
      { q: 'Mes clientes doivent-elles installer une application ?', a: 'Non. Elles ouvrent leur carte depuis un lien ou en scannant un QR code au salon, et peuvent l’ajouter à leur écran d’accueil.' },
    ],
  },
  nail_studio: {
    title: 'Carte de fidélité pour onglerie — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour ongleries : un nail art offert après des rendez-vous réguliers, sans application à installer. Essai gratuit.',
    heading: 'Une carte de fidélité pour les ongleries',
    intro: 'Gel, remplissage, nail art : vos clientes reviennent toutes les quelques semaines. Remerciez-les avec une carte qui se remplit à chaque rendez-vous.',
    mockBusiness: 'Studio Lina',
    examples: [
      { title: 'Par passage', text: 'Un nail art offert au 7e rendez-vous, après 6 passages.' },
      { title: 'Par prestation', text: 'Une pose complète rapporte plus de points qu’un remplissage ; un soin des mains offert à 80 points.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré ; 10 % de remise sur le prochain rendez-vous à 100 points.' },
    ],
    faq: [
      { q: 'Je travaille seule. Est-ce assez rapide ?', a: 'Oui. Un scan et une confirmation à la fin du rendez-vous, et la visite est enregistrée avec les prestations réalisées.' },
      { q: 'Puis-je mettre la carte aux couleurs de mon studio ?', a: 'Oui, selon votre offre : votre nom, vos couleurs et votre récompense apparaissent sur la carte de la cliente.' },
    ],
  },
  spa_wellness: {
    title: 'Carte de fidélité pour spa et bien-être — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour spas et centres de bien-être : un soin offert à vos clients réguliers, sans application. Essai gratuit.',
    heading: 'Une carte de fidélité pour les spas et centres de bien-être',
    intro: 'Hammam, gommage, soin du visage : les clients qui reviennent méritent une attention. La carte compte pour vous et leur montre la prochaine récompense.',
    mockBusiness: 'Spa Dar Essalem',
    examples: [
      { title: 'Par passage', text: 'Une séance de hammam offerte après 5 passages, valable 6 mois.' },
      { title: 'Par prestation', text: 'Un soin du visage rapporte 25 points, un gommage 15 ; un gommage offert à 100 points.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré ; 20 dinars de remise sur le prochain soin à 250 points.' },
    ],
    faq: [
      { q: 'La récompense peut-elle expirer ?', a: 'Oui, si vous le souhaitez : vous fixez sa durée de validité après déblocage, de quelques jours à deux ans.' },
      { q: 'Dois-je changer mon système de réservation ?', a: 'Non. {PRODUCT} s’occupe uniquement de la fidélité ; vos réservations et paiements restent les mêmes.' },
    ],
  },
  massage_center: {
    title: 'Carte de fidélité pour centre de massage — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour centres de massage : un massage offert après des séances régulières, sans application. Essai gratuit.',
    heading: 'Une carte de fidélité pour les centres de massage',
    intro: 'Les séances régulières font vivre un centre de massage. Rendez-les gratifiantes : chaque séance rapproche vos clients d’une séance offerte.',
    mockBusiness: 'Centre Rayhane',
    examples: [
      { title: 'Par passage', text: 'Un massage de 30 minutes offert après 8 séances.' },
      { title: 'Par prestation', text: 'Un massage de 60 minutes rapporte deux fois plus de points qu’un de 30 ; une séance offerte à 100 points.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré ; 15 % de remise sur la prochaine séance à 200 points.' },
    ],
    faq: [
      { q: 'Plusieurs praticiens travaillent ici. Chacun peut-il valider ?', a: 'Oui. Chaque praticien a un compte d’équipe ; le gérant voit chaque validation et peut contrôler les montants déclarés.' },
      { q: 'Que voient les clients ?', a: 'Leur carte à votre nom, les séances comptées, combien il en reste avant la récompense et le QR code à présenter.' },
    ],
  },
  car_wash_detailing: {
    title: 'Carte de fidélité pour lavage et esthétique auto — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour stations de lavage et esthétique auto : un lavage offert après 9 passages, validé en un scan. Essai gratuit.',
    heading: 'Une carte de fidélité pour le lavage et l’esthétique auto',
    intro: 'Les conducteurs lavent souvent leur voiture au plus près. Donnez-leur une raison de revenir chez vous : chaque lavage les rapproche d’un lavage offert.',
    mockBusiness: 'Clean Auto Sfax',
    examples: [
      { title: 'Par passage', text: 'Le 10e lavage offert après 9 passages.' },
      { title: 'Par prestation', text: 'Un nettoyage intérieur rapporte plus de points qu’un lavage extérieur ; un intérieur offert à 150 points.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré ; 10 dinars de remise sur la prochaine prestation à 120 points.' },
    ],
    faq: [
      { q: 'La carte suit-elle le client ou la voiture ?', a: 'Le client : la carte est sur son téléphone, quelle que soit la voiture qu’il amène.' },
      { q: 'Mon équipe travaille dehors. Le scan fonctionne-t-il ?', a: 'Oui. L’équipe scanne le QR code avec un téléphone ; la carte du client s’ouvre même sans connexion.' },
    ],
  },
  fitness_studio: {
    title: 'Carte de fidélité pour studio de fitness — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour studios de fitness : récompensez l’assiduité avec un cours offert, sans application à installer. Essai gratuit.',
    heading: 'Une carte de fidélité pour les studios de fitness',
    intro: 'Revenir est le plus difficile à l’entraînement. Récompensez l’assiduité : chaque cours ou séance s’ajoute à la carte, et la récompense montre le progrès.',
    mockBusiness: 'Studio Move',
    examples: [
      { title: 'Par passage', text: 'Un cours offert après 10 présences, valable 2 mois.' },
      { title: 'Par prestation', text: 'Une séance de coaching individuel rapporte plus de points qu’un cours collectif ; un cours offert à 100 points.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré ; 10 % de remise sur le prochain coaching à 200 points.' },
    ],
    faq: [
      { q: 'Puis-je limiter à une présence par jour ?', a: 'Oui. Un délai minimum entre deux visites évite qu’un passage soit compté deux fois par erreur.' },
      { q: 'Est-ce un système d’abonnement ou de contrôle d’accès ?', a: 'Non. {PRODUCT} est uniquement une carte de fidélité : gardez vos abonnements et votre contrôle d’accès actuels.' },
    ],
  },
  coffee_shop: {
    title: 'Carte de fidélité pour café — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour cafés : un espresso offert après 9 cafés, ouverte depuis un QR code au comptoir, sans application. Essai gratuit.',
    heading: 'Une carte de fidélité pour les cafés',
    intro: 'Vos habitués passent chaque matin. Transformez cette habitude en récompense : chaque café ajoute un tampon et l’espresso offert se débloque tout seul.',
    mockBusiness: 'Café Sidi',
    examples: [
      { title: 'Par passage', text: 'Un espresso offert après 9 cafés, valable 2 mois.' },
      { title: 'Par prestation', text: 'Un cappuccino rapporte plus de points qu’un thé ; une viennoiserie offerte à 60 points.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré à la caisse ; 5 dinars de remise à 100 points.' },
    ],
    faq: [
      { q: 'Le comptoir est plein aux heures de pointe. Enregistrer un passage est-il rapide ?', a: 'Oui. Scannez le QR code du client et confirmez : quelques secondes suffisent, et un délai minimum empêche de compter deux fois le même passage.' },
      { q: 'Est-ce que cela remplace ma caisse ?', a: 'Non. Gardez votre caisse et vos moyens de paiement : {PRODUCT} enregistre seulement les passages et les récompenses.' },
    ],
  },
  other: {
    title: 'Carte de fidélité pour entreprises de services — {PRODUCT}',
    description: 'Une carte de fidélité digitale pour toute activité de service avec des clients réguliers : pressing, retouches, toilettage, photo. Essai gratuit.',
    heading: 'Une carte de fidélité pour votre activité de service',
    intro: 'Pressing, retouches, toilettage, studio photo : si vos clients reviennent, {PRODUCT} peut les récompenser. Partez d’un programme vierge et adaptez-le.',
    mockBusiness: 'Pressing El Amen',
    examples: [
      { title: 'Par passage', text: 'Une prestation offerte après 8 passages, quel que soit votre métier.' },
      { title: 'Par prestation', text: 'Chaque prestation rapporte ses propres points ; vous choisissez le seuil et la récompense.' },
      { title: 'Par montant dépensé', text: 'Un point par dinar déclaré ; une remise fixe ou un cadeau au seuil que vous fixez.' },
    ],
    faq: [
      { q: 'Mon métier n’est pas dans la liste. Puis-je utiliser {PRODUCT} ?', a: 'Oui. Choisissez ce type d’activité : vous partez d’un programme vierge et ajoutez vos prestations et votre récompense.' },
      { q: 'Quelle récompense puis-je offrir ?', a: 'Une prestation offerte, une remise en pourcentage ou en montant, ou une récompense libre décrite avec vos mots.' },
    ],
  },
};

const ar: Record<string, CategoryCopy> = {
  barbershop: {
    title: 'بطاقة ولاء للحلاقين — {PRODUCT}',
    description: 'بطاقة ولاء رقمية لمحلات الحلاقة: حلاقة مجانية بعد 8 زيارات، تُفتح من رمز QR بدون تطبيق. جرّبها مجانًا.',
    heading: 'بطاقة ولاء لمحلات الحلاقة',
    intro: 'حرفاؤك الدائمون يعودون كل أسبوعين إلى أربعة أسابيع. كافئ هذه العادة: كل حلاقة تضيف ختمًا، والحلاقة المجانية تُفتح وحدها.',
    mockBusiness: 'حلاق نور',
    examples: [
      { title: 'حسب الزيارة', text: 'الحلاقة التاسعة مجانية بعد 8 زيارات، صالحة 3 أشهر بعد فتحها.' },
      { title: 'حسب الخدمة', text: 'الحلاقة مع اللحية تمنح نقاطًا أكثر من تحديد سريع؛ تهذيب لحية مجاني عند 100 نقطة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به عند الكونتوار؛ تخفيض 20٪ على الحلاقة القادمة عند 150 نقطة.' },
    ],
    faq: [
      { q: 'حرفائي يحجزون عبر إنستغرام أو بالهاتف. هل هذا مشكل؟', a: 'لا. واصل الحجز كما تفعل اليوم: البطاقة تسجّل الزيارة فقط عندما يكون الحريف عندك.' },
      { q: 'هل يمكن للحلاقين تأكيد الزيارات بأنفسهم؟', a: 'نعم. لكل حلاق حساب فريق، يمسح رمز QR ويؤكّد الزيارة، وترى أنت من أكّد ماذا.' },
    ],
  },
  hair_beauty_salon: {
    title: 'بطاقة ولاء لصالونات التجميل والتصفيف — {PRODUCT}',
    description: 'بطاقة ولاء رقمية لصالونات التصفيف والتجميل: كافئي الصبغة والقصّ والعناية، بدون تطبيق للحريفات. جرّبيها مجانًا.',
    heading: 'بطاقة ولاء لصالونات التصفيف والتجميل',
    intro: 'صبغة، تسريحة، عناية: لكل خدمة قيمتها. كافئي حريفاتك الوفيّات بإنصاف، بدون بطاقات ورقية تضيع في الحقيبة.',
    mockBusiness: 'صالون ياسمين',
    examples: [
      { title: 'حسب الزيارة', text: 'تسريحة مجانية بعد 6 زيارات، مهما كانت الخدمة.' },
      { title: 'حسب الخدمة', text: 'الصبغة 30 نقطة، القصّ 15، العناية 10؛ عناية بالشعر مجانية عند 120 نقطة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به؛ تخفيض 15 دينارًا على الزيارة القادمة عند 200 نقطة.' },
    ],
    faq: [
      { q: 'هل يمكن أن تختلف المكافأة حسب الخدمة؟', a: 'نعم. مع الاحتساب حسب الخدمة، تُحسب الصبغة أكثر من التسريحة، وأنتِ من يحدّد عتبة المكافأة.' },
      { q: 'هل تحتاج الحريفات إلى تثبيت تطبيق؟', a: 'لا. تفتح الحريفة بطاقتها من رابط أو بمسح رمز QR في الصالون، ويمكنها إضافتها إلى الشاشة الرئيسية.' },
    ],
  },
  nail_studio: {
    title: 'بطاقة ولاء لصالونات الأظافر — {PRODUCT}',
    description: 'بطاقة ولاء رقمية لصالونات الأظافر: رسم أظافر مجاني بعد مواعيد منتظمة، بدون تطبيق. جرّبيها مجانًا.',
    heading: 'بطاقة ولاء لصالونات الأظافر',
    intro: 'جل، تعبئة، رسم أظافر: حريفاتك يعدن كل بضعة أسابيع. اشكريهن ببطاقة تمتلئ مع كل موعد.',
    mockBusiness: 'ستوديو لينا',
    examples: [
      { title: 'حسب الزيارة', text: 'رسم أظافر مجاني في الموعد السابع، بعد 6 زيارات.' },
      { title: 'حسب الخدمة', text: 'التركيب الكامل يمنح نقاطًا أكثر من التعبئة؛ عناية باليدين مجانية عند 80 نقطة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به؛ تخفيض 10٪ على الموعد القادم عند 100 نقطة.' },
    ],
    faq: [
      { q: 'أعمل وحدي. هل الأمر سريع بما يكفي؟', a: 'نعم. مسح واحد وتأكيد واحد في آخر الموعد، وتُسجَّل الزيارة مع الخدمات المقدّمة.' },
      { q: 'هل يمكنني وضع ألوان صالوني على البطاقة؟', a: 'نعم، حسب العرض: اسمك وألوانك ومكافأتك تظهر على بطاقة الحريفة.' },
    ],
  },
  spa_wellness: {
    title: 'بطاقة ولاء للسبا ومراكز العافية — {PRODUCT}',
    description: 'بطاقة ولاء رقمية للسبا ومراكز العافية: عناية مجانية لحرفائك الدائمين، بدون تطبيق. جرّبها مجانًا.',
    heading: 'بطاقة ولاء للسبا ومراكز العافية',
    intro: 'حمّام، تقشير، عناية بالوجه: الحرفاء الذين يعودون يستحقون لفتة. البطاقة تحسب عنك وتُريهم المكافأة القادمة.',
    mockBusiness: 'سبا دار السلام',
    examples: [
      { title: 'حسب الزيارة', text: 'حصة حمّام مجانية بعد 5 زيارات، صالحة 6 أشهر.' },
      { title: 'حسب الخدمة', text: 'العناية بالوجه 25 نقطة، التقشير 15؛ تقشير مجاني عند 100 نقطة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به؛ تخفيض 20 دينارًا على العناية القادمة عند 250 نقطة.' },
    ],
    faq: [
      { q: 'هل يمكن أن تنتهي صلاحية المكافأة؟', a: 'نعم إن أردت: تحدّد مدة صلاحيتها بعد فتحها، من بضعة أيام إلى سنتين.' },
      { q: 'هل عليّ تغيير نظام الحجز؟', a: 'لا. {PRODUCT} يهتمّ بالولاء فقط، وتبقى الحجوزات والمدفوعات كما هي.' },
    ],
  },
  massage_center: {
    title: 'بطاقة ولاء لمراكز التدليك — {PRODUCT}',
    description: 'بطاقة ولاء رقمية لمراكز التدليك: حصة تدليك مجانية بعد حصص منتظمة، تُفتح من رمز QR بدون تطبيق. جرّبها مجانًا.',
    heading: 'بطاقة ولاء لمراكز التدليك',
    intro: 'الحصص المنتظمة هي ما يُبقي مركز التدليك حيًّا. اجعلها مُجزية: كل حصة تقرّب حريفك من حصة مجانية.',
    mockBusiness: 'مركز ريحان',
    examples: [
      { title: 'حسب الزيارة', text: 'تدليك 30 دقيقة مجانًا بعد 8 حصص.' },
      { title: 'حسب الخدمة', text: 'تدليك 60 دقيقة يمنح ضعف نقاط تدليك 30 دقيقة؛ حصة مجانية عند 100 نقطة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به؛ تخفيض 15٪ على الحصة القادمة عند 200 نقطة.' },
    ],
    faq: [
      { q: 'يعمل عندي عدة معالجين. هل يمكن لكل واحد التأكيد؟', a: 'نعم. لكل معالج حساب فريق، ويرى صاحب المركز كل تأكيد ويمكنه مراجعة المبالغ المصرَّح بها.' },
      { q: 'ماذا يرى الحرفاء؟', a: 'بطاقتهم باسمك، والحصص المحسوبة، وكم بقي قبل المكافأة، ورمز QR للعرض.' },
    ],
  },
  car_wash_detailing: {
    title: 'بطاقة ولاء لغسيل وتلميع السيارات — {PRODUCT}',
    description: 'بطاقة ولاء رقمية لمحطات غسيل وتلميع السيارات: غسلة مجانية بعد 9 زيارات، تُؤكَّد بمسح واحد. جرّبها مجانًا.',
    heading: 'بطاقة ولاء لغسيل وتلميع السيارات',
    intro: 'كثير من السائقين يغسلون سياراتهم في أقرب مكان. أعطهم سببًا للعودة إليك: كل غسلة تقرّبهم من غسلة مجانية.',
    mockBusiness: 'كلين أوتو صفاقس',
    examples: [
      { title: 'حسب الزيارة', text: 'الغسلة العاشرة مجانية بعد 9 زيارات.' },
      { title: 'حسب الخدمة', text: 'التنظيف الداخلي يمنح نقاطًا أكثر من الغسيل الخارجي؛ تنظيف داخلي مجاني عند 150 نقطة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به؛ تخفيض 10 دنانير على الخدمة القادمة عند 120 نقطة.' },
    ],
    faq: [
      { q: 'هل البطاقة مرتبطة بالحريف أم بالسيارة؟', a: 'بالحريف: البطاقة على هاتفه، مهما كانت السيارة التي يأتي بها.' },
      { q: 'فريقي يعمل في الخارج. هل يعمل المسح؟', a: 'نعم. يمسح الفريق رمز QR بالهاتف، وتُفتح بطاقة الحريف حتى بدون اتصال.' },
    ],
  },
  fitness_studio: {
    title: 'بطاقة ولاء لاستوديوهات اللياقة — {PRODUCT}',
    description: 'بطاقة ولاء رقمية لاستوديوهات اللياقة: كافئ المواظبة بحصة مجانية بعد حضور منتظم، بدون تطبيق. جرّبها مجانًا.',
    heading: 'بطاقة ولاء لاستوديوهات اللياقة',
    intro: 'العودة هي أصعب ما في التمرين. كافئ المواظبة: كل حصة تُضاف إلى البطاقة، والمكافأة تُظهر التقدّم.',
    mockBusiness: 'ستوديو موف',
    examples: [
      { title: 'حسب الزيارة', text: 'حصة مجانية بعد 10 حضور، صالحة شهرين.' },
      { title: 'حسب الخدمة', text: 'حصة التدريب الفردي تمنح نقاطًا أكثر من الحصة الجماعية؛ حصة جماعية مجانية عند 100 نقطة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به؛ تخفيض 10٪ على حصة التدريب الفردي القادمة عند 200 نقطة.' },
    ],
    faq: [
      { q: 'هل يمكن تحديد حضور واحد في اليوم؟', a: 'نعم. مدة دنيا بين زيارتين تمنع احتساب الزيارة مرتين عن طريق الخطأ.' },
      { q: 'هل هو نظام اشتراكات أو مراقبة دخول؟', a: 'لا. {PRODUCT} بطاقة ولاء فقط: احتفظ باشتراكاتك ونظام الدخول الحاليين.' },
    ],
  },
  coffee_shop: {
    title: 'بطاقة ولاء للمقاهي — {PRODUCT}',
    description: 'بطاقة ولاء رقمية للمقاهي: إسبريسو مجاني بعد 9 فناجين، تُفتح من رمز QR عند الكونتوار، دون تثبيت أي تطبيق. تجربة مجانية.',
    heading: 'بطاقة ولاء للمقاهي',
    intro: 'زبائنك الدائمون يمرّون كل صباح. حوّل هذه العادة إلى مكافأة: كل قهوة تضيف ختمًا، والإسبريسو المجاني يُفتح تلقائيًا.',
    mockBusiness: 'مقهى سيدي',
    examples: [
      { title: 'حسب الزيارة', text: 'إسبريسو مجاني بعد 9 فناجين، صالح لمدة شهرين.' },
      { title: 'حسب الخدمة', text: 'الكابتشينو يمنح نقاطًا أكثر من الشاي؛ قطعة معجنات مجانية عند 60 نقطة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به عند الصندوق؛ خصم 5 دنانير عند 100 نقطة.' },
    ],
    faq: [
      { q: 'الكونتوار مزدحم في ساعات الذروة. هل تسجيل الزيارة سريع؟', a: 'نعم. امسح رمز QR الخاص بالزبون وأكّد: تكفي ثوانٍ قليلة، ومدة دنيا بين زيارتين تمنع احتساب الزيارة نفسها مرتين.' },
      { q: 'هل يحلّ محلّ آلة الصندوق؟', a: 'لا. احتفظ بصندوقك ووسائل الدفع كما هي: {PRODUCT} يسجّل الزيارات والمكافآت فقط.' },
    ],
  },
  other: {
    title: 'بطاقة ولاء لمؤسسات الخدمات — {PRODUCT}',
    description: 'بطاقة ولاء رقمية لكل نشاط خدمات له حرفاء دائمون: تنظيف الملابس، الخياطة، العناية بالحيوانات، التصوير. جرّبها مجانًا.',
    heading: 'بطاقة ولاء لنشاطك في الخدمات',
    intro: 'تنظيف الملابس، الخياطة، العناية بالحيوانات، استوديو التصوير: إن كان حرفاؤك يعودون، يمكن لـ{PRODUCT} مكافأتهم. ابدأ ببرنامج فارغ وعدّله.',
    mockBusiness: 'مصبغة الأمان',
    examples: [
      { title: 'حسب الزيارة', text: 'خدمة مجانية بعد 8 زيارات، مهما كانت حرفتك.' },
      { title: 'حسب الخدمة', text: 'لكل خدمة نقاطها؛ وأنت تختار العتبة والمكافأة.' },
      { title: 'حسب المبلغ', text: 'نقطة لكل دينار يُصرَّح به؛ تخفيض ثابت أو هدية عند العتبة التي تحدّدها.' },
    ],
    faq: [
      { q: 'نشاطي غير موجود في القائمة. هل يمكنني استعمال {PRODUCT}؟', a: 'نعم. اختر هذا النوع من النشاط: تبدأ ببرنامج فارغ وتضيف خدماتك ومكافأتك.' },
      { q: 'ما المكافأة التي يمكنني تقديمها؟', a: 'خدمة مجانية، أو تخفيض بنسبة أو بمبلغ ثابت، أو مكافأة حرّة تصفها بكلماتك.' },
    ],
  },
};

/** Validated when loaded, like the shared copy (the build fails on a malformed entry). */
export const CATEGORY_COPY: Record<Locale, Record<string, CategoryCopy>> = Object.fromEntries(
  Object.entries({ fr, ar, en }).map(([l, m]) => [l, Object.fromEntries(Object.entries(m).map(([code, c]) => [code, CategoryCopy.parse(c)]))]),
) as Record<Locale, Record<string, CategoryCopy>>;
