require("dotenv").config();
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const requireAuth = require("./middleware/auth.middleware");

const app = express();

app.use(cors({ origin: "http://localhost:3000", credentials: true }));
app.use(express.json());
app.use(cookieParser());

// Routes publiques
app.use("/api/auth", require("./routes/auth.routes"));

// Site client (Weyhana Shop) : catalogue, commande et suivi, sans connexion
app.use("/api/boutique", require("./routes/boutique.routes"));

// Routes protégées : sans cookie valide -> 401
app.use("/api/clients", requireAuth, require("./routes/client.routes"));
app.use("/api/produits", requireAuth, require("./routes/produit.routes"));
app.use("/api/commandes", requireAuth, require("./routes/commande.routes"));
app.use("/api/livraisons", requireAuth, require("./routes/livraison.routes"));
app.use("/api/livreurs", requireAuth, require("./routes/livreur.routes"));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`API sur http://localhost:${PORT}`));
