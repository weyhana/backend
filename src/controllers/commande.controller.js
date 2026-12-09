const pool = require("../config/database");
const { httpError, restoreStock, cancelOrder, sendError } = require("../utils/commandes");
const { creerCommande } = require("../utils/creerCommande");

exports.getAll = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.IdCommande, c.IdClient, c.Statut, c.Total, c.DateCommande,
              CONCAT(cl.prenom, ' ', cl.nom) AS Client,
              (SELECT COALESCE(SUM(l.Quantite), 0) FROM commande_ligne l WHERE l.IdCommande = c.IdCommande) AS NbArticles,
              lv.IdLivraison, lv.NumeroSuivi, lv.Statut AS StatutLivraison
         FROM commande c
         JOIN client cl ON cl.IdClient = c.IdClient
         LEFT JOIN livraison lv ON lv.IdCommande = c.IdCommande
        ORDER BY c.IdCommande DESC`
    );
    res.json(rows);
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
      `SELECT IdLivraison, Adresse, Livreur, NumeroSuivi, Statut,
              DATE_FORMAT(DatePrevue, '%Y-%m-%d') AS DatePrevue, Notes
         FROM livraison WHERE IdCommande = ?`,
      [id]
    );
    res.json({ ...rows[0], lignes, livraison: livraisons[0] || null });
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

// Changement de statut de la commande : confirmer ou annuler
// ("livree" est mis à jour automatiquement par le suivi de livraison)
exports.updateStatut = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const { statut } = req.body || {};
    await conn.beginTransaction();

    if (statut === "annulee") {
      await cancelOrder(conn, id, "Commande annulée");
    } else if (statut === "confirmee") {
      const [rows] = await conn.query("SELECT Statut FROM commande WHERE IdCommande = ? FOR UPDATE", [id]);
      if (rows.length === 0) throw httpError(404, "Commande introuvable.");
      if (rows[0].Statut !== "en_attente") throw httpError(400, "Seule une commande en attente peut être confirmée.");
      await conn.query("UPDATE commande SET Statut = 'confirmee' WHERE IdCommande = ?", [id]);
    } else {
      throw httpError(400, "Statut non autorisé.");
    }

    await conn.commit();
    res.json({ message: "Statut mis à jour." });
  } catch (err) {
    await conn.rollback().catch(() => {});
    sendError(res, err);
  } finally {
    conn.release();
  }
};

exports.remove = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    await conn.beginTransaction();
    const [rows] = await conn.query("SELECT Statut FROM commande WHERE IdCommande = ? FOR UPDATE", [id]);
    if (rows.length === 0) throw httpError(404, "Commande introuvable.");
    // Une commande encore active remet ses produits en stock ; les lignes et la livraison partent en cascade
    if (rows[0].Statut === "en_attente" || rows[0].Statut === "confirmee") await restoreStock(conn, id);
    await conn.query("DELETE FROM commande WHERE IdCommande = ?", [id]);
    await conn.commit();
    res.json({ message: "Commande supprimée." });
  } catch (err) {
    await conn.rollback().catch(() => {});
    sendError(res, err);
  } finally {
    conn.release();
  }
};
