USE shop;

-- À exécuter UNE SEULE FOIS (une 2e exécution donne "Duplicate column name", sans danger)
ALTER TABLE produit
  ADD COLUMN image_url VARCHAR(500) NULL,
  ADD COLUMN description TEXT NULL,
  ADD COLUMN categorie VARCHAR(60) NULL;
