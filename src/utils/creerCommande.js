const { httpError, trackingNumber } = require("./commandes");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Crée commande + lignes + livraison + 1re étape. La transaction doit DÉJÀ être ouverte
// (conn.beginTransaction) : l'appelant fait le commit / rollback.
// Utilisé par le tableau de bord (commande.controller) ET par le site client (boutique.controller).
async function creerCommande(conn, { idClient, lignes, livraison, numeroSuivi }) {
  const adresse = livraison && typeof livraison.adresse === "string" ? livraison.adresse.trim() : "";
  if (!adresse) throw httpError(400, "L'adresse de livraison est obligatoire.");
  if (adresse.length > 255) throw httpError(400, "Adresse trop longue.");
  const datePrevue = livraison && livraison.datePrevue ? String(livraison.datePrevue) : null;
  if (datePrevue && !DATE_RE.test(datePrevue)) throw httpError(400, "Date de livraison invalide.");
  const livreur = livraison && livraison.livreur ? String(livraison.livreur).trim().slice(0, 100) : null;
  const notes = livraison && livraison.notes ? String(livraison.notes).trim() : null;

  if (!Array.isArray(lignes) || lignes.length === 0) throw httpError(400, "Ajoute au moins un produit.");

  // Regroupe les quantités par produit
  const quantites = new Map();
  for (const l of lignes) {
    const idProduit = Number(l.id_produit);
    const q = Number(l.quantite);
    if (!Number.isInteger(idProduit) || idProduit <= 0 || !Number.isInteger(q) || q <= 0)
      throw httpError(400, "Produit ou quantité invalide.");
    quantites.set(idProduit, (quantites.get(idProduit) || 0) + q);
  }
  const ids = [...quantites.keys()];

  const [clients] = await conn.query("SELECT IdClient FROM client WHERE IdClient = ?", [idClient]);
  if (clients.length === 0) throw httpError(400, "Client introuvable.");

  // FOR UPDATE : bloque ces produits pendant la transaction (pas de stock négatif)
  const [produits] = await conn.query(
    "SELECT id_produit, nom, prix, stock FROM produit WHERE id_produit IN (?) FOR UPDATE",
    [ids]
  );
  if (produits.length !== ids.length) throw httpError(400, "Un des produits n'existe plus.");

  let total = 0;
  for (const p of produits) {
    const q = quantites.get(p.id_produit);
    if (q > p.stock) throw httpError(400, `Stock insuffisant pour « ${p.nom} » (il en reste ${p.stock}).`);
    total += Number(p.prix) * q;
  }
  total = Math.round(total * 100) / 100; // le total est TOUJOURS recalculé ici

  const [cmd] = await conn.query("INSERT INTO commande (IdClient, Statut, Total) VALUES (?, 'en_attente', ?)", [idClient, total]);
  const idCommande = cmd.insertId;

  for (const p of produits) {
    const q = quantites.get(p.id_produit);
    await conn.query(
      "INSERT INTO commande_ligne (IdCommande, id_produit, Quantite, PrixUnitaire) VALUES (?, ?, ?, ?)",
      [idCommande, p.id_produit, q, p.prix]
    );
    await conn.query("UPDATE produit SET stock = stock - ? WHERE id_produit = ?", [q, p.id_produit]);
  }

  const suivi = numeroSuivi || trackingNumber(idCommande);
  const [lv] = await conn.query(
    "INSERT INTO livraison (IdCommande, Adresse, Livreur, NumeroSuivi, DatePrevue, Notes, Statut) VALUES (?, ?, ?, ?, ?, ?, 'en_preparation')",
    [idCommande, adresse, livreur || null, suivi, datePrevue, notes || null]
  );
  await conn.query(
    "INSERT INTO livraison_etape (IdLivraison, Statut, Commentaire) VALUES (?, 'en_preparation', 'Commande enregistrée')",
    [lv.insertId]
  );

  return { idCommande, idLivraison: lv.insertId, numeroSuivi: suivi, total };
}

module.exports = { creerCommande };
