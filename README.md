# Grid Stories

Application autonome de suivi de carrière F1 25. Elle fonctionne sans serveur, compte externe, clé API ou base de données.

## Stockage

Les carrières sont enregistrées dans `localStorage` du navigateur. Elles restent disponibles après un rechargement sur le même appareil et dans le même navigateur.

## Fonctionnalités locales

- Jusqu'à 3 carrières Solo
- Jusqu'à 5 salons Coop sur le même appareil
- Classements pilotes et écuries
- Gestion du calendrier et des résultats
- Entretiens, articles et questions générés localement
- Saisie manuelle des captures et des incidents

La lecture automatique de captures nécessite un service externe et n'est pas activée dans la version autonome.

## Lancer ou publier

Ouvrir `public/index.html` directement dans un navigateur, ou publier le dossier `public/` sur GitHub Pages.

## Pistes pour la suite

- Comptes avec mot de passe (l'identifiant pilote seul donne accès aux carrières)
- Passage à la saison suivante avec le même pilote
- Modification du pilote et de l'écurie en cours de carrière
