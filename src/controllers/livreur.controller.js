const pool = require("../config/database");
const { httpError, sendError } = require("../utils/commandes");

const PHONE_RE = /^[+()\d][\d\s().-]{5,19}$/;
const txt = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function lire(body) {
  const nom = txt(body && body.Nom, 100);
  const prenom = txt(body && body.Prenom, 100);
  const telephone = txt(body && body.Telephone, 20);
  if (!nom) throw httpError(400, "Le nom du livreur est obligatoire.");
  if (telephone && !PHONE_RE.test(telephone)) throw httpError(400, "Numéro de téléphone invalide.");
  return { nom, prenom, telephone: telephone || null };
}

function dupError(err) {
  if (err && err.code === "ER_DUP_ENTRY") return httpError(409, "Ce numéro de téléphone est déjà utilisé par un autre livreur.");
  return err;
}

exports.getAll = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT lr.IdLivreur, lr.Nom, lr.Prenom, lr.Telephone, lr.Actif, lr.DateCreation,
              (SELECT COUNT(*) FROM livraison lv WHERE lv.IdLivreur = lr.IdLivreur
                  AND lv.Statut IN ('created', 'started')) AS NbEnCours,
              (SELECT COUNT(*) FROM livraison lv WHERE lv.IdLivreur = lr.IdLivreur
                  AND lv.Statut = 'finished') AS NbTerminees
         FROM livreur lr
        ORDER BY lr.Actif DESC, lr.Nom, lr.Prenom`
    );
    res.json(rows.map((r) => ({ ...r, Actif: Boolean(r.Actif) })));
  } catch (err) {
    sendError(res, err);
  }
};

exports.create = async (req, res) => {
  try {
    const d = lire(req.body);
    const [r] = await pool.query("INSERT INTO livreur (Nom, Prenom, Telephone) VALUES (?, ?, ?)", [d.nom, d.prenom, d.telephone]);
    res.status(201).json({ IdLivreur: r.insertId });
  } catch (err) {
    sendError(res, dupError(err));
  }
};

exports.update = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const d = lire(req.body);
    const actif = req.body && req.body.Actif === false ? 0 : 1;
    const [r] = await pool.query(
      "UPDATE livreur SET Nom = ?, Prenom = ?, Telephone = ?, Actif = ? WHERE IdLivreur = ?",
      [d.nom, d.prenom, d.telephone, actif, id]
    );
    if (r.affectedRows === 0) throw httpError(404, "Livreur introuvable.");
    res.json({ message: "Livreur mis à jour." });
  } catch (err) {
    sendError(res, dupError(err));
  }
};

exports.remove = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [r] = await pool.query("DELETE FROM livreur WHERE IdLivreur = ?", [id]);
    if (r.affectedRows === 0) throw httpError(404, "Livreur introuvable.");
    res.json({ message: "Livreur supprimé." });
  } catch (err) {
    if (err && err.code === "ER_ROW_IS_REFERENCED_2")
      return sendError(res, httpError(409, "Ce livreur a des livraisons : désactive-le au lieu de le supprimer."));
    sendError(res, err);
  }
};
