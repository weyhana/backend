const pool = require("../config/database");
const { httpError, restoreStock, sendError } = require("../utils/commandes");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIVREUR_NOM = "TRIM(CONCAT(lr.Prenom, ' ', lr.Nom))";

exports.getAll = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT lv.IdLivraison, lv.IdCommande, lv.Adresse, lv.IdLivreur, ${LIVREUR_NOM} AS Livreur,
              lv.NumeroSuivi, lv.Statut,
              DATE_FORMAT(lv.DatePrevue, '%Y-%m-%d') AS DatePrevue, lv.DateCreation,
              c.Total, CONCAT(cl.prenom, ' ', cl.nom) AS Client
         FROM livraison lv
         JOIN commande c ON c.IdCommande = lv.IdCommande
         JOIN client cl ON cl.IdClient = c.IdClient
         LEFT JOIN livreur lr ON lr.IdLivreur = lv.IdLivreur
        ORDER BY lv.IdLivraison DESC`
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
      `SELECT lv.IdLivraison, lv.IdCommande, lv.Adresse, lv.IdLivreur, ${LIVREUR_NOM} AS Livreur,
              lr.Telephone AS LivreurTelephone, lv.NumeroSuivi, lv.Statut,
              DATE_FORMAT(lv.DatePrevue, '%Y-%m-%d') AS DatePrevue, lv.Notes, lv.DateCreation,
              lv.DateDebut, lv.DateFin, lv.DateAnnulation, lv.MotifAnnulation,
              c.Total, c.Statut AS StatutCommande,
              CONCAT(cl.prenom, ' ', cl.nom) AS Client, cl.telephone
         FROM livraison lv
         JOIN commande c ON c.IdCommande = lv.IdCommande
         JOIN client cl ON cl.IdClient = c.IdClient
         LEFT JOIN livreur lr ON lr.IdLivreur = lv.IdLivreur
        WHERE lv.IdLivraison = ?`,
      [id]
    );
    if (rows.length === 0) throw httpError(404, "Livraison introuvable.");
    res.json(rows[0]);
  } catch (err) {
    sendError(res, err);
  }
};

// Modifier les informations (adresse, livreur, date prévue, notes)
exports.update = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { adresse, idLivreur, datePrevue, notes } = req.body || {};
    const adr = typeof adresse === "string" ? adresse.trim() : "";
    if (!adr) throw httpError(400, "L'adresse de livraison est obligatoire.");
    if (adr.length > 255) throw httpError(400, "Adresse trop longue.");
    if (datePrevue && !DATE_RE.test(String(datePrevue))) throw httpError(400, "Date de livraison invalide.");

    const [cur] = await pool.query("SELECT Statut, IdLivreur FROM livraison WHERE IdLivraison = ?", [id]);
    if (cur.length === 0) throw httpError(404, "Livraison introuvable.");
    if (cur[0].Statut === "finished" || cur[0].Statut === "cancelled")
      throw httpError(400, "Cette livraison est terminée : elle ne peut plus être modifiée.");

    let livreurId = null;
    if (idLivreur !== undefined && idLivreur !== null && idLivreur !== "") {
      livreurId = Number(idLivreur);
      if (!Number.isInteger(livreurId) || livreurId <= 0) throw httpError(400, "Livreur invalide.");
      const [lr] = await pool.query("SELECT Actif FROM livreur WHERE IdLivreur = ?", [livreurId]);
      if (lr.length === 0) throw httpError(400, "Livreur introuvable.");
      if (!lr[0].Actif && livreurId !== cur[0].IdLivreur) throw httpError(400, "Ce livreur est désactivé.");
    }
    if (cur[0].Statut === "started" && livreurId === null)
      throw httpError(400, "Une livraison en cours doit avoir un livreur.");

    await pool.query(
      "UPDATE livraison SET Adresse = ?, IdLivreur = ?, DatePrevue = ?, Notes = ? WHERE IdLivraison = ?",
      [adr, livreurId, datePrevue || null, notes ? String(notes).trim() : null, id]
    );
    res.json({ message: "Livraison mise à jour." });
  } catch (err) {
    sendError(res, err);
  }
};

// Verrouille la livraison et vérifie son statut actuel
async function lockLivraison(conn, id, statutsAcceptes, messageErreur) {
  const [rows] = await conn.query(
    "SELECT IdCommande, Statut, IdLivreur FROM livraison WHERE IdLivraison = ? FOR UPDATE",
    [id]
  );
  const lv = rows[0];
  if (!lv) throw httpError(404, "Livraison introuvable.");
  if (!statutsAcceptes.includes(lv.Statut)) throw httpError(400, messageErreur);
  return lv;
}

// created -> started
exports.demarrer = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    await conn.beginTransaction();
    const lv = await lockLivraison(conn, id, ["created"], "Seule une livraison « créée » peut être démarrée.");
    if (lv.IdLivreur == null) throw httpError(400, "Affecte d'abord un livreur à cette livraison.");
    await conn.query("UPDATE livraison SET Statut = 'started', DateDebut = NOW() WHERE IdLivraison = ?", [id]);
    await conn.commit();
    res.json({ message: "Livraison démarrée." });
  } catch (err) {
    await conn.rollback().catch(() => {});
    sendError(res, err);
  } finally {
    conn.release();
  }
};

// started -> finished  (+ la commande passe automatiquement à finished)
exports.terminer = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    await conn.beginTransaction();
    const lv = await lockLivraison(conn, id, ["started"], "Seule une livraison démarrée peut être terminée.");
    await conn.query("UPDATE livraison SET Statut = 'finished', DateFin = NOW() WHERE IdLivraison = ?", [id]);
    await conn.query("UPDATE commande SET Statut = 'finished' WHERE IdCommande = ?", [lv.IdCommande]);
    await conn.commit();
    res.json({ message: "Livraison terminée : la commande est terminée aussi." });
  } catch (err) {
    await conn.rollback().catch(() => {});
    sendError(res, err);
  } finally {
    conn.release();
  }
};

// created | started -> cancelled, avec un motif obligatoire (+ commande annulée, stock remis)
exports.annuler = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const motif = req.body && typeof req.body.motif === "string" ? req.body.motif.trim() : "";
    if (motif.length < 3) throw httpError(400, "Le commentaire est obligatoire pour justifier l'annulation.");
    if (motif.length > 500) throw httpError(400, "Commentaire trop long (500 caractères maximum).");

    await conn.beginTransaction();
    const lv = await lockLivraison(
      conn, id, ["created", "started"], "Cette livraison est terminée ou déjà annulée : annulation impossible."
    );
    await restoreStock(conn, lv.IdCommande);
    await conn.query(
      "UPDATE livraison SET Statut = 'cancelled', DateAnnulation = NOW(), MotifAnnulation = ? WHERE IdLivraison = ?",
      [motif, id]
    );
    await conn.query("UPDATE commande SET Statut = 'cancelled' WHERE IdCommande = ?", [lv.IdCommande]);
    await conn.commit();
    res.json({ message: "Livraison annulée. La commande est annulée et les produits sont remis en stock." });
  } catch (err) {
    await conn.rollback().catch(() => {});
    sendError(res, err);
  } finally {
    conn.release();
  }
};
