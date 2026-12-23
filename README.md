# Grid Stories

Application de suivi de carrière F1 25. Le site statique est prévu pour GitHub Pages ; les carrières et leurs résultats sont sauvegardés dans Supabase et accessibles sur plusieurs appareils.

## Configuration Supabase

1. Dans **SQL Editor**, exécute [`supabase/schema.sql`](supabase/schema.sql). Les tables de comptes, sessions et carrières sont privées ; seul le serveur y accède.
2. Dans `supabase-config.js`, renseigne l'URL du projet et sa clé publique `anon`/`publishable`.
3. Dans **Edge Functions → Secrets**, définis `GRID_STORIES_SERVICE_KEY` avec une clé secrète Supabase renouvelée, puis `GRID_STORIES_CODE_PEPPER` avec une longue valeur aléatoire. Ne publie jamais ces valeurs. Garde le pepper secret et stable : le changer rendrait les codes existants introuvables.
4. Depuis la racine du dépôt, déploie la fonction avec Supabase CLI : `supabase functions deploy grid-stories --project-ref iyuemlgdknbnkoaohhxy`.

La connexion utilise un code secret choisi par le joueur, d'au moins 12 caractères. Le code est normalisé et haché côté serveur ; il n'est pas enregistré en clair. Il n'y a pas de récupération sans email : si le code est perdu, le compte ne peut pas être récupéré.

La clé publique du navigateur n'est pas un secret. Ne mets jamais une clé secrète Supabase dans `supabase-config.js` ou dans le code client.

## Publication GitHub Pages

Dans **Settings → Pages**, choisis **GitHub Actions** comme source. Dans **Actions**, lance une première fois le workflow **Deploy static site to GitHub Pages** ; il publiera ensuite le site à chaque changement sur `main`.

## Fonctionnalités

- 3 carrières Solo et 5 salons Coop enregistrés en base
- Création de compte et connexion avec un code secret personnel
- Partage des salons Coop entre appareils via un code
- Classements, calendrier, résultats, articles et interviews
- Saisie manuelle des résultats ; l'analyse automatique d'images nécessite un service IA externe
