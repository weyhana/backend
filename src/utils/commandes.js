// Statuts (valeurs stockées en base)
const COMMANDE_STATUTS = ["created", "finished", "cancelled"];
const LIVRAISON_STATUTS = ["created", "started", "finished", "cancelled"];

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
  const [lignes] = await conn.query("SELECT id_produit, Quantite FROM commande_ligne WHERE IdCommande = ?", [idCommande]);
  for (const l of lignes) {
    await conn.query("UPDATE produit SET stock = stock + ? WHERE id_produit = ?", [l.Quantite, l.id_produit]);
  }
}

// "Prise en charge" : un livreur est affecté, ou la livraison a démarré / est terminée.
// Une livraison annulée n'est plus prise en charge.
function estPriseEnCharge(livraison) {
  if (!livraison || !livraison.Statut) return false;
  if (livraison.Statut === "cancelled") return false;
  return livraison.Statut === "started" || livraison.Statut === "finished" || livraison.IdLivreur != null;
}

function sendError(res, err) {
  if (err && err.status) return res.status(err.status).json({ message: err.message });
  console.error(err);
  return res.status(500).json({ message: "Erreur serveur." });
}

module.exports = { COMMANDE_STATUTS, LIVRAISON_STATUTS, httpError, trackingNumber, restoreStock, estPriseEnCharge, sendError };
