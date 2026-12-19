# Fonctionnement

Pour des raisons d'optimisation, le bot listera d'abord les `@rôles` d'abord lorsqu'un fil doit être mis à jour. Ensuite, il vérifiera si certains utilisateurs (qui n'ont pas de rôle/rôle autorisé) peuvent voir le fil et les ajoutera à cette liste.
De plus, s'il n'y a aucun rôle dans le serveur, le bot traitera la liste des membres à la place.

Notez que le rôle sera listé si certains utilisateurs ayant le rôle ne sont pas dans le fil de discussion.

Après avoir fait la liste des utilisateurs et rôles à mentionner, il y a deux possibilités :
- Si un ancien message du bot existe, le bot le modifiera avec la liste.
- Sinon, le bot enverra un nouveau message avec le *placeholder*[^1] configuré (pour éviter de notifier les utilisateurs) puis le modifiera avec la liste.

Après avoir envoyé/édité le message, le bot modifiera le message en utilisant le *placeholder* configuré.

Dans le cas où un grand nombre de rôles et d'utilisateurs sont à ajouter, le bot fera une gestion par lot de 90 pour éviter de dépasser la limite de caractères d'un message Discord.

> [!WARNING]
> Le message ne sera donc pas supprimé pour empêcher la création d'une notification "blanche" (apparaissant quand un nouveau message est envoyé dans le fil). En utilisant un ancien message, le bot ne créera aucune notification pour les utilisateurs qui ont déjà été ajoutés au fil.  
> Le bot gardera les messages pour les éditer si le fil a besoin d'être mise à jour. Pour ne pas avoir à rechercher systématiquement le message, le bot gardera l'ID du message dans une base de données.  
> Avec cela, les anciens utilisateurs n'auront donc pas de notification du tout.


## Nettoyage de la configuration

Quand un rôle, un salon, un forum, une catégorie ou un fil est supprimé, il est retiré des listes suivies et ignorées (et des rôles limités à certains salons).
Les suppressions faites pendant que le bot est hors ligne sont rattrapées au démarrage, puis une fois par jour. Un fil n'est retiré que si Discord confirme qu'il n'existe plus : les fils archivés sont conservés.

[^1]: `_ _` par défaut
