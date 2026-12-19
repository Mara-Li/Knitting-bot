# Configuration

La commande `/config` ouvre le panneau de configuration de Magnette. Elle n'a pas d'option : tout se règle dans le panneau, et chaque changement est enregistré immédiatement.

Le sélecteur **Pages**, en bas du panneau, permet de passer d'une page à l'autre. Chaque page se termine par le **comportement actuel** du bot : **qui** est ajouté, **où** et **quand**. Le panneau se ferme après 10 minutes d'inactivité, et au plus tard après 15 minutes ; relancez `/config` pour le rouvrir.

## 🎯 Filtres

![img.png](../_media/config/filtre.png)

Limiter l'ajout à certains rôles ou salons :
- **Seulement certains rôles** : seuls les membres ayant un rôle suivi sont ajoutés.
- **Seulement certains salons** : seuls les fils des salons[^1] suivis sont mis à jour.
- **Rôles limités à certains salons** : chaque rôle n'est ajouté que dans les salons qui lui sont associés. Ce filtre ne peut pas être utilisé avec les deux autres.

Sans filtre, toutes les personnes qui peuvent voir un fil y sont ajoutées, sauf les rôles et salons ignorés.

Activer un filtre dont la liste est vide ouvre directement cette liste dans la page **Rôles et salons** : tant qu'elle est vide, personne n'est ajouté.

## 📋 Rôles et salons
![img.png](../_media/config/role_salon.png)
Choisir les rôles et salons suivis ou ignorés. Seules les listes utilisées par les filtres actifs sont affichées :

| Liste | Utilisée quand |
|---|---|
| Rôles suivis | **Seulement certains rôles** est activé |
| Rôles ignorés | **Rôles limités à certains salons** est désactivé (ils l'emportent sur les rôles suivis) |
| Salons suivis | **Seulement certains salons** est activé |
| Salons ignorés | **Seulement certains salons** est désactivé |
| Rôles associés à des salons | **Rôles limités à certains salons** est activé |
| Rôles ignorés dans certains salons | **Rôles limités à certains salons** est désactivé |

Les autres listes restent accessibles avec l'option **Afficher les listes inactives** du sélecteur : elles s'appliqueront si vous changez de filtre.

Les salons regroupent les catégories, salons textuels, forums et fils. Suivre ou ignorer une catégorie ou un forum s'applique à tous leurs fils.

Un élément ne peut pas être à la fois suivi et ignoré : l'ajouter à une liste le retire de l'autre.

Les sélecteurs de Discord sont limités à 25 éléments par validation : au-delà, la liste est découpée en pages (◀ ▶), et une nouvelle page apparaît quand la dernière est pleine. Si vous cochez plus de 25 éléments dans un même sélecteur, Discord refuse la validation et rien n'est enregistré.

Pour ajouter beaucoup d'éléments d'un coup, le bouton **➕ Ajouter en masse** ouvre une fenêtre avec 5 sélecteurs, soit jusqu'à 125 éléments par validation. Les éléments déjà présents sont ignorés, et la liste est paginée automatiquement.

Pour les rôles associés à des salons, la liste affiche le nombre de salons de chaque rôle ; choisissez un rôle pour voir et modifier ses salons.

Pour un grand nombre de fils, privilégiez leur catégorie ou leur forum : un seul élément s'applique à tous leurs fils.

## ⚡ Déclenchement

![img.png](../_media/config/declenchement.png)

Choisir quand le bot ajoute les membres :
- Création d'un fil.
- Modification des permissions d'un salon, d'une catégorie ou d'un forum.
- Modification des rôles d'un membre (nécessite la permission **Voir les logs du serveur**).
- Arrivée d'un membre sur le serveur.

Le **mode manuel** désactive tous ces évènements : les fils ne sont alors mis à jour qu'avec [`/update`](update.md).

## ⚙️ Général

![img.png](../_media/config/general.png)

- **Salon de logs** : salon où Magnette indique les membres qu'il ajoute. Videz le sélecteur pour désactiver les logs.
- **Langue** : langue des logs et du panneau.
- **Épingler le message** : épingle le message du bot dans chaque fil (voir ci-dessous).
- **Message du bot** : le bouton **Modifier** ouvre une fenêtre pour changer le message (*placeholder*) envoyé dans les fils. Laissez-le vide pour revenir au message par défaut `_ _`. Les émojis d'autres serveurs ne sont pas supportés.

### Épingler le message

Le bot envoie un message (`_ _` par défaut) dans le fil, puis le modifie pour ajouter les membres sans les mentionner. Lors des mises à jour suivantes, il réutilise ce message, dont l'identifiant est enregistré.

Dans de rares cas, le message peut ne pas être retrouvé alors qu'il existe. Épingler le message permet de le retrouver plus facilement.

> [!caution]
> Si le message n'est retrouvé ni dans la base ni dans les messages épinglés, le bot le cherche dans les derniers messages du fil. S'il n'est toujours pas trouvé, un nouveau message est envoyé.

[^1]: Les salons incluent ici les fils, salons textuels, forums et catégories.
