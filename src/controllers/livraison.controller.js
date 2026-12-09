const pool = require("../config/database");
const { LIVRAISON_STATUTS, httpError, cancelOrder, sendError } = require("../utils/commandes");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FLOW = ["en_preparation", "expediee", "en_transit", "livree"];

exports.getAll = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT lv.IdLivraison, lv.IdCommande, lv.Adresse, lv.Livreur, lv.NumeroSuivi, lv.Statut,
              DATE_FORMAT(lv.DatePrevue, '%Y-%m-%d') AS DatePrevue, lv.DateCreation,
              c.Total, CONCAT(cl.prenom, ' ', cl.nom) AS Client
         FROM livraison lv
         JOIN commande c ON c.IdCommande = lv.IdCommande
         JOIN client cl ON cl.IdClient = c.IdClient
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
      `SELECT lv.IdLivraison, lv.IdCommande, lv.Adresse, lv.Livreur, lv.NumeroSuivi, lv.Statut,
              DATE_FORMAT(lv.DatePrevue, '%Y-%m-%d') AS DatePrevue, lv.Notes, lv.DateCreation,
              c.Total, c.Statut AS StatutCommande,
              CONCAT(cl.prenom, ' ', cl.nom) AS Client, cl.telephone
         FROM livraison lv
         JOIN commande c ON c.IdCommande = lv.IdCommande
         JOIN client cl ON cl.IdClient = c.IdClient
        WHERE lv.IdLivraison = ?`,
      [id]
    );
    if (rows.length === 0) throw httpError(404, "Livraison introuvable.");
    const [etapes] = await pool.query(
      "SELECT IdEtape, Statut, Commentaire, DateEtape FROM livraison_etape WHERE IdLivraison = ? ORDER BY IdEtape ASC",
      [id]
    );
    res.json({ ...rows[0], etapes });
  } catch (err) {
    sendError(res, err);
  }
};

// Modifier les informations (adresse, livreur, date prévue, notes)
exports.update = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { adresse, livreur, datePrevue, notes } = req.body || {};
    const adr = typeof adresse === "string" ? adresse.trim() : "";
    if (!adr) throw httpError(400, "L'adresse de livraison est obligatoire.");
    if (datePrevue && !DATE_RE.test(String(datePrevue))) throw httpError(400, "Date de livraison invalide.");

    const [result] = await pool.query(
      "UPDATE livraison SET Adresse = ?, Livreur = ?, DatePrevue = ?, Notes = ? WHERE IdLivraison = ?",
      [adr, livreur ? String(livreur).trim().slice(0, 100) : null, datePrevue || null, notes ? String(notes).trim() : null, id]
    );
    if (result.affectedRows === 0) throw httpError(404, "Livraison introuvable.");
    res.json({ message: "Livraison mise à jour." });
  } catch (err) {
    sendError(res, err);
  }
};

// Ajouter une étape de suivi : on ne peut qu'avancer (ou annuler)
exports.addEtape = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const { statut, commentaire } = req.body || {};
    const comment = commentaire ? String(commentaire).trim().slice(0, 255) : null;
    if (!LIVRAISON_STATUTS.includes(statut)) throw httpError(400, "Statut de livraison invalide.");

    await conn.beginTransaction();
    const [rows] = await conn.query("SELECT IdCommande, Statut FROM livraison WHERE IdLivraison = ? FOR UPDATE", [id]);
    const livraison = rows[0];
    if (!livraison) throw httpError(404, "Livraison introuvable.");
    if (livraison.Statut === "livree" || livraison.Statut === "annulee")
      throw httpError(400, "Cette livraison est terminée : plus de changement possible.");

    if (statut === "annulee") {
      await cancelOrder(conn, livraison.IdCommande, comment || "Livraison annulée");
    } else {
      if (FLOW.indexOf(statut) <= FLOW.indexOf(livraison.Statut))
        throw httpError(400, "Tu ne peux pas revenir à une étape précédente.");
      await conn.query("UPDATE livraison SET Statut = ? WHERE IdLivraison = ?", [statut, id]);
      await conn.query("INSERT INTO livraison_etape (IdLivraison, Statut, Commentaire) VALUES (?, ?, ?)", [id, statut, comment]);
      if (statut === "livree") {
        await conn.query("UPDATE commande SET Statut = 'livree' WHERE IdCommande = ?", [livraison.IdCommande]);
      } else {
        await conn.query("UPDATE commande SET Statut = 'confirmee' WHERE IdCommande = ? AND Statut = 'en_attente'", [livraison.IdCommande]);
      }
    }

    await conn.commit();
    res.json({ message: "Suivi mis à jour." });
  } catch (err) {
    await conn.rollback().catch(() => {});
    sendError(res, err);
  } finally {
    conn.release();
  }
};
