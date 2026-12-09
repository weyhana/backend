const LIVRAISON_STATUTS = ["en_preparation", "expediee", "en_transit", "livree", "annulee"];

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Numéro de suivi lisible : WS-20261207-00012
function trackingNumber(idCommande) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `WS-${ymd}-${String(idCommande).padStart(5, "0")}`;
}

// Remet en stock les produits d'une commande
async function restoreStock(conn, idCommande) {
  await conn.query(
    `UPDATE produit p
       JOIN commande_ligne l ON l.id_produit = p.id_produit
        SET p.stock = p.stock + l.Quantite
      WHERE l.IdCommande = ?`,
    [idCommande]
  );
}

// Annule une commande : stock remis, livraison annulée avec une étape dans l'historique
async function cancelOrder(conn, idCommande, commentaire) {
  const [rows] = await conn.query("SELECT Statut FROM commande WHERE IdCommande = ? FOR UPDATE", [idCommande]);
  const commande = rows[0];
  if (!commande) throw httpError(404, "Commande introuvable.");
  if (commande.Statut === "annulee") return;
  if (commande.Statut === "livree") throw httpError(400, "Une commande livrée ne peut pas être annulée.");

  await restoreStock(conn, idCommande);
  await conn.query("UPDATE commande SET Statut = 'annulee' WHERE IdCommande = ?", [idCommande]);

  const [lv] = await conn.query("SELECT IdLivraison, Statut FROM livraison WHERE IdCommande = ?", [idCommande]);
  const livraison = lv[0];
  if (livraison && livraison.Statut !== "annulee" && livraison.Statut !== "livree") {
    await conn.query("UPDATE livraison SET Statut = 'annulee' WHERE IdLivraison = ?", [livraison.IdLivraison]);
    await conn.query(
      "INSERT INTO livraison_etape (IdLivraison, Statut, Commentaire) VALUES (?, 'annulee', ?)",
      [livraison.IdLivraison, commentaire || "Commande annulée"]
    );
  }
}

function sendError(res, err) {
  if (err && err.status) return res.status(err.status).json({ message: err.message });
  console.error(err);
  return res.status(500).json({ message: "Erreur serveur." });
}

module.exports = { LIVRAISON_STATUTS, httpError, trackingNumber, restoreStock, cancelOrder, sendError };
