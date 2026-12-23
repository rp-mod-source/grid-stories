# Grid Stories

Application de suivi de carrière F1 25. Le site statique est prévu pour GitHub Pages ; les carrières et leurs résultats sont sauvegardés dans Supabase et accessibles sur plusieurs appareils.

## Configuration Supabase

1. Dans **SQL Editor**, exécute [`supabase/schema.sql`](supabase/schema.sql) pour activer les sauvegardes en ligne.
2. Dans **Authentication → Sign In / Providers → Email**, désactive **Confirm email**. Fais-le avant de créer ton compte.

L'URL Supabase et la clé publique sont déjà renseignées dans `supabase-config.js`. La connexion utilise ton adresse email et un mot de passe ; aucune fonction serveur ni clé secrète supplémentaire n'est nécessaire. Sans confirmation, Supabase ne vérifie pas que l'adresse t'appartient : utilise une adresse que tu contrôles.

## Publication GitHub Pages

Dans **Settings → Pages**, choisis **GitHub Actions** comme source. Dans **Actions**, lance une première fois le workflow **Deploy static site to GitHub Pages** ; il publiera ensuite le site à chaque changement sur `main`.

## Fonctionnalités

- 3 carrières Solo et 5 salons Coop enregistrés en base
- Création de compte et connexion par email et mot de passe
- Partage des salons Coop entre appareils via un code
- Classements, calendrier, résultats, articles et interviews
- Saisie manuelle des résultats ; l'analyse automatique d'images nécessite un service IA externe
