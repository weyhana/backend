const pool = require("../config/database");
const { httpError, restoreStock, estPriseEnCharge, sendError } = require("../utils/commandes");
const { creerCommande } = require("../utils/creerCommande");

exports.getAll = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.IdCommande, c.IdClient, c.Statut, c.Total, c.DateCommande,
              CONCAT(cl.prenom, ' ', cl.nom) AS Client,
              (SELECT COALESCE(SUM(l.Quantite), 0) FROM commande_ligne l WHERE l.IdCommande = c.IdCommande) AS NbArticles,
              lv.IdLivraison, lv.NumeroSuivi, lv.Statut AS StatutLivraison, lv.IdLivreur
         FROM commande c
         JOIN client cl ON cl.IdClient = c.IdClient
         LEFT JOIN livraison lv ON lv.IdCommande = c.IdCommande
        ORDER BY c.IdCommande DESC`
    );
    // Verrouillee = déjà prise en charge pour la livraison : suppression interdite
    res.json(
      rows.map((r) => ({ ...r, Verrouillee: estPriseEnCharge({ Statut: r.StatutLivraison, IdLivreur: r.IdLivreur }) }))
    );
  } catch (err) {
    sendError(res, err);
  }
};

exports.getById = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.query(
      `SELECT c.IdCommande, c.IdClient, c.Statut, c.Total, c.DateCommande,
              cl.prenom, cl.nom, cl.email, cl.telephone, cl.ville, cl.quartier
         FROM commande c JOIN client cl ON cl.IdClient = c.IdClient
        WHERE c.IdCommande = ?`,
      [id]
    );
    if (rows.length === 0) throw httpError(404, "Commande introuvable.");

    const [lignes] = await pool.query(
      `SELECT l.IdLigne, l.id_produit, p.nom AS Produit, l.Quantite, l.PrixUnitaire
         FROM commande_ligne l JOIN produit p ON p.id_produit = l.id_produit
        WHERE l.IdCommande = ? ORDER BY l.IdLigne`,
      [id]
    );
    const [livraisons] = await pool.query(
      `SELECT lv.IdLivraison, lv.Adresse, lv.IdLivreur, TRIM(CONCAT(lr.Prenom, ' ', lr.Nom)) AS Livreur,
              lv.NumeroSuivi, lv.Statut, DATE_FORMAT(lv.DatePrevue, '%Y-%m-%d') AS DatePrevue,
              lv.Notes, lv.MotifAnnulation
         FROM livraison lv LEFT JOIN livreur lr ON lr.IdLivreur = lv.IdLivreur
        WHERE lv.IdCommande = ?`,
      [id]
    );
    const livraison = livraisons[0] || null;
    res.json({ ...rows[0], lignes, livraison, Verrouillee: estPriseEnCharge(livraison) });
  } catch (err) {
    sendError(res, err);
  }
};

// Création depuis le tableau de bord (la logique est dans utils/creerCommande.js)
exports.create = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { IdClient, lignes, livraison } = req.body || {};
    const idClient = Number(IdClient);
    if (!Number.isInteger(idClient) || idClient <= 0) throw httpError(400, "Choisis un client.");

    await conn.beginTransaction();
    const r = await creerCommande(conn, { idClient, lignes, livraison });
    await conn.commit();
    res.status(201).json({ IdCommande: r.idCommande, IdLivraison: r.idLivraison });
  } catch (err) {
    await conn.rollback().catch(() => {});
    sendError(res, err);
  } finally {
    conn.release();
  }
};

// Le statut d'une commande n'est PLUS modifiable à la main :
//   created   : à la création
//   finished  : envoyé automatiquement quand la livraison est terminée
//   cancelled : envoyé automatiquement quand la livraison est annulée (avec un motif)

// Suppression : interdite dès que la commande est prise en charge pour la livraison.
// (contrôle fait ICI, côté serveur : il vaut aussi pour quelqu'un qui appelle l'API directement)
exports.remove = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT c.Statut, lv.Statut AS StatutLivraison, lv.IdLivreur
         FROM commande c LEFT JOIN livraison lv ON lv.IdCommande = c.IdCommande
        WHERE c.IdCommande = ? FOR UPDATE`,
      [id]
    );
    if (rows.length === 0) throw httpError(404, "Commande introuvable.");
    const r = rows[0];
    if (estPriseEnCharge({ Statut: r.StatutLivraison, IdLivreur: r.IdLivreur })) {
      throw httpError(
        409,
        "Cette commande est déjà prise en charge pour la livraison : elle ne peut plus être supprimée. Annule la livraison avec un motif si nécessaire."
      );
    }
    // Une commande encore active remet ses produits en stock (une commande annulée l'a déjà fait)
    if (r.Statut === "created") await restoreStock(conn, id);
    await conn.query("DELETE FROM commande WHERE IdCommande = ?", [id]); // lignes + livraison partent en cascade
    await conn.commit();
    res.json({ message: "Commande supprimée." });
  } catch (err) {
    await conn.rollback().catch(() => {});
    sendError(res, err);
  } finally {
    conn.release();
  }
};
