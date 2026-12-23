# Grid Stories

Application de suivi de carrière F1 25. Le site statique est prévu pour GitHub Pages ; les carrières et leurs résultats sont sauvegardés dans Supabase et accessibles sur plusieurs appareils.

## Configuration Supabase

1. Crée un projet sur [supabase.com](https://supabase.com/).
2. Dans **SQL Editor**, exécute le contenu de [`supabase/schema.sql`](supabase/schema.sql). Les politiques RLS limitent l'accès aux propriétaires et aux membres des salons.
3. Dans **Authentication → URL Configuration**, définis comme URL du site `https://rp-mod-source.github.io/grid-stories/` et ajoute cette même URL aux redirections autorisées. Active la connexion par email.
4. Dans **Project Settings → API**, copie l'URL du projet et la clé publique `anon`/`publishable` dans `supabase-config.js`.

La clé publique est prévue pour le navigateur ; ne mets jamais la clé `service_role` dans ce dépôt. Les règles RLS protègent les données.

## Publication GitHub Pages

Dans **Settings → Pages**, choisis **GitHub Actions** comme source. Dans **Actions**, lance une première fois le workflow **Deploy static site to GitHub Pages** ; il publiera ensuite le site à chaque changement sur `main`.

## Fonctionnalités

- 3 carrières Solo et 5 salons Coop enregistrés en base
- Accès sécurisé par lien de connexion email
- Partage des salons Coop entre appareils via un code
- Classements, calendrier, résultats, articles et interviews
- Saisie manuelle des résultats ; l'analyse automatique d'images nécessite un service IA externe
