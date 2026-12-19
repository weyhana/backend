const crypto = require("crypto");
const pool = require("../config/database");
const { httpError, sendError } = require("../utils/commandes");
const { creerCommande } = require("../utils/creerCommande");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+()\d][\d\s().-]{5,19}$/;
const MAX_LIGNES = 20;
const MAX_QTE = 10;

const txt = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Numéro de suivi impossible à deviner : WS-7K3QF9XM
function suiviAleatoire() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(8);
  let s = "";
  for (let i = 0; i < 8; i++) s += alphabet[bytes[i] % alphabet.length];
  return `WS-${s}`;
}

// GET /api/boutique/produits : le catalogue (public, lecture seule, champs utiles uniquement)
exports.produits = async (req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT id_produit, nom, prix, stock, image_url, description, categorie FROM produit ORDER BY id_produit DESC"
    );
    res.set("Cache-Control", "no-store");
    res.json(rows);
  } catch (err) {
    sendError(res, err);
  }
};

// POST /api/boutique/commandes : commande passée par un client SANS compte
exports.commander = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { client, lignes, livraison } = req.body || {};
    const prenom = txt(client && client.prenom, 100);
    const nom = txt(client && client.nom, 100);
    const telephone = txt(client && client.telephone, 20);
    const email = txt(client && client.email, 150).toLowerCase();
    const ville = txt(client && client.ville, 100);
    const adresse = txt(livraison && livraison.adresse, 255);
    const notesClient = txt(livraison && livraison.notes, 500);

    if (!prenom || !nom) throw httpError(400, "Prénom et nom obligatoires.");
    if (!PHONE_RE.test(telephone)) throw httpError(400, "Numéro de téléphone invalide.");
    if (email && !EMAIL_RE.test(email)) throw httpError(400, "Email invalide.");
    if (!adresse) throw httpError(400, "L'adresse de livraison est obligatoire.");
    if (!Array.isArray(lignes) || lignes.length === 0) throw httpError(400, "Ton panier est vide.");
    if (lignes.length > MAX_LIGNES) throw httpError(400, "Panier trop grand.");
    for (const l of lignes) {
      if (Number(l.quantite) > MAX_QTE) throw httpError(400, `Maximum ${MAX_QTE} exemplaires par produit.`);
    }

    await conn.beginTransaction();

    // Retrouve le client par email, sinon le crée. On NE modifie JAMAIS un client existant
    // à partir d'une saisie publique : les coordonnées saisies vont dans les notes de livraison.
    let idClient = null;
    if (email) {
      const [found] = await conn.query("SELECT IdClient FROM client WHERE email = ?", [email]);
      if (found.length > 0) idClient = found[0].IdClient;
    }
    if (idClient === null) {
      const [ins] = await conn.query(
        "INSERT INTO client (nom, prenom, email, telephone, ville) VALUES (?, ?, ?, ?, ?)",
        [nom, prenom, email || null, telephone, ville || null]
      );
      idClient = ins.insertId;
    }

    const contact = `Commande en ligne : ${prenom} ${nom}, tél. ${telephone}${email ? `, ${email}` : ""}`;
    const notes = notesClient ? `${contact}\n${notesClient}` : contact;

    const r = await creerCommande(conn, {
      idClient,
      lignes: lignes.map((l) => ({ id_produit: l.id_produit, quantite: l.quantite })),
      livraison: { adresse: ville ? `${adresse}, ${ville}` : adresse, notes },
      numeroSuivi: suiviAleatoire(),
    });

    await conn.commit();
    res.status(201).json({ numeroSuivi: r.numeroSuivi, total: r.total });
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (err && err.code === "ER_DUP_ENTRY") return res.status(409).json({ message: "Réessaie dans un instant." });
    sendError(res, err);
  } finally {
    conn.release();
  }
};

// GET /api/boutique/suivi/:numero : suivi public (aucune donnée personnelle renvoyée)
exports.suivi = async (req, res) => {
  try {
    const numero = txt(req.params.numero, 30).toUpperCase();
    const [rows] = await pool.query(
      `SELECT lv.NumeroSuivi, lv.Statut, DATE_FORMAT(lv.DatePrevue, '%Y-%m-%d') AS DatePrevue,
              lv.DateDebut, lv.DateFin, lv.DateAnnulation,
              c.IdCommande, c.Total, c.DateCommande
         FROM livraison lv JOIN commande c ON c.IdCommande = lv.IdCommande
        WHERE lv.NumeroSuivi = ?`,
      [numero]
    );
    if (rows.length === 0) throw httpError(404, "Aucune commande avec ce numéro de suivi.");
    const lv = rows[0];

    const [lignes] = await pool.query(
      `SELECT p.nom AS Produit, l.Quantite, l.PrixUnitaire
         FROM commande_ligne l JOIN produit p ON p.id_produit = l.id_produit
        WHERE l.IdCommande = ?`,
      [lv.IdCommande]
    );

    // Historique construit à partir des dates de la livraison (le motif d'annulation reste interne)
    const etapes = [{ Statut: "created", Commentaire: "Commande enregistrée", DateEtape: lv.DateCommande }];
    if (lv.DateDebut) etapes.push({ Statut: "started", Commentaire: "Livraison en cours", DateEtape: lv.DateDebut });
    if (lv.DateFin) etapes.push({ Statut: "finished", Commentaire: "Colis remis au client", DateEtape: lv.DateFin });
    if (lv.DateAnnulation) etapes.push({ Statut: "cancelled", Commentaire: "Commande annulée", DateEtape: lv.DateAnnulation });

    res.set("Cache-Control", "no-store");
    res.json({
      numeroSuivi: lv.NumeroSuivi,
      statut: lv.Statut,
      datePrevue: lv.DatePrevue,
      dateCommande: lv.DateCommande,
      total: lv.Total,
      etapes,
      lignes,
    });
  } catch (err) {
    sendError(res, err);
  }
};
