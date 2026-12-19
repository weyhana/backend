-- ============================================================
--  REFONTE : table livreur, nouveaux statuts, suppression de livraison_etape
--  (commande_ligne est CONSERVÉE)
--  A LANCER UNE SEULE FOIS, en entier. Fais un export de la base "shop" avant.
-- ============================================================
USE shop;
SET SQL_SAFE_UPDATES = 0;

-- 1) Nouvelle table livreur
CREATE TABLE IF NOT EXISTS livreur (
  IdLivreur INT AUTO_INCREMENT PRIMARY KEY,
  Nom VARCHAR(100) NOT NULL,
  Prenom VARCHAR(100) NOT NULL DEFAULT '',
  Telephone VARCHAR(20) NULL UNIQUE,
  Actif TINYINT(1) NOT NULL DEFAULT 1,
  DateCreation TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2) Nouvelles colonnes dans livraison
ALTER TABLE livraison
  ADD COLUMN IdLivreur INT NULL AFTER Adresse,
  ADD COLUMN DateDebut DATETIME NULL,
  ADD COLUMN DateFin DATETIME NULL,
  ADD COLUMN DateAnnulation DATETIME NULL,
  ADD COLUMN MotifAnnulation VARCHAR(500) NULL;

-- 3) Les livreurs déjà saisis en texte deviennent de vrais livreurs
INSERT INTO livreur (Nom)
  SELECT DISTINCT TRIM(Livreur) FROM livraison WHERE Livreur IS NOT NULL AND TRIM(Livreur) <> '';

UPDATE livraison lv
  JOIN livreur l ON l.Nom = TRIM(lv.Livreur)
   SET lv.IdLivreur = l.IdLivreur
 WHERE lv.Livreur IS NOT NULL AND TRIM(lv.Livreur) <> '';

-- 4) On garde les dates de l'ancien historique (livraison_etape) avant de le supprimer
UPDATE livraison lv
   SET lv.DateDebut = COALESCE(
         (SELECT MIN(e.DateEtape) FROM livraison_etape e
           WHERE e.IdLivraison = lv.IdLivraison AND e.Statut IN ('expediee', 'en_transit')),
         lv.DateCreation)
 WHERE lv.Statut IN ('expediee', 'en_transit', 'livree');

UPDATE livraison lv
   SET lv.DateFin = COALESCE(
         (SELECT MAX(e.DateEtape) FROM livraison_etape e
           WHERE e.IdLivraison = lv.IdLivraison AND e.Statut = 'livree'),
         lv.DateCreation)
 WHERE lv.Statut = 'livree';

UPDATE livraison lv
   SET lv.DateAnnulation = COALESCE(
         (SELECT MAX(e.DateEtape) FROM livraison_etape e
           WHERE e.IdLivraison = lv.IdLivraison AND e.Statut = 'annulee'),
         lv.DateCreation),
       lv.MotifAnnulation = COALESCE(
         (SELECT MAX(e.Commentaire) FROM livraison_etape e
           WHERE e.IdLivraison = lv.IdLivraison AND e.Statut = 'annulee'),
         'Annulée (avant la refonte)')
 WHERE lv.Statut = 'annulee';

-- 5) Nouveaux statuts
UPDATE livraison SET Statut = CASE Statut
    WHEN 'en_preparation' THEN 'created'
    WHEN 'expediee'       THEN 'started'
    WHEN 'en_transit'     THEN 'started'
    WHEN 'livree'         THEN 'finished'
    WHEN 'annulee'        THEN 'cancelled'
    ELSE Statut END;

UPDATE commande SET Statut = CASE Statut
    WHEN 'en_attente' THEN 'created'
    WHEN 'confirmee'  THEN 'created'
    WHEN 'livree'     THEN 'finished'
    WHEN 'annulee'    THEN 'cancelled'
    ELSE Statut END;

ALTER TABLE livraison MODIFY Statut VARCHAR(20) NOT NULL DEFAULT 'created';
ALTER TABLE commande  MODIFY Statut VARCHAR(20) NOT NULL DEFAULT 'created';

-- 6) Nettoyage : l'ancienne colonne texte et l'ancien historique disparaissent
ALTER TABLE livraison
  DROP COLUMN Livreur,
  ADD CONSTRAINT fk_livraison_livreur FOREIGN KEY (IdLivreur) REFERENCES livreur (IdLivreur);

DROP TABLE IF EXISTS livraison_etape;

SET SQL_SAFE_UPDATES = 1;
