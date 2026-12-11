# Simulateur de devis automobile

Calcule la prime annuelle d’un véhicule ou d’une flotte : RC, garanties, EV CAT, taxes et frais.
Page statique sans dépendance : ouvrez `index.html`.

## Calcul

```
RC          = grille RC × (1 + majoration) × CRM
GA          = somme des garanties (Annexe 1)
EV CAT      = 3,5 % × RC + 1,5 % × GA
Prime nette = RC + GA + EV CAT
Taxes       = 16,5 % × RC + 15 % × (GA + EV CAT)
Prime TTC   = Prime nette + Taxes + 17 DH + assistance
```

Les taxes, l’EV CAT, les frais, l’assistance et la majoration RC se modifient dans « Tarif et paramètres ».
Les taux des garanties et la grille RC sont dans `js/engine.js`.

## Règles de souscription

- Une seule couverture de dommages : Tierce, collision déplafonnée ou collision plafonnée.
- Tierce, Rachat de vétusté et Perte financière réservés aux véhicules de moins de 7 ans à la date d’effet.
- « Inondations » et « Valeur à neuf » exigent une Tierce, dont elles reprennent la franchise.
- Bris de glaces : valeur déclarée d’au moins 5 000 DH.
- Utilitaires (C1, C2) : RC seule, l’Annexe 1 ne tarifie pas leurs garanties.
- Un véhicule incomplet ou invalide n’a pas de prime et n’entre pas dans le total.

## Import CSV

Exportez un devis pour obtenir le modèle. Codes de la colonne « Dommages » : `T1` à `T5` (Tierce), `DTA` (collision déplafonnée), `C1` à `C5` (collision plafonnée).
Codes de la colonne « Garanties », séparés par des espaces : `inc vol bdg inond vaneuf rachat perte assistance`.

## Tests

```
node --test tests/engine.test.js
```

## Données

Le devis en cours reste dans le navigateur (`localStorage`). Rien n’est envoyé à un serveur.
