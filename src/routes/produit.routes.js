const express = require('express');
const router = express.Router();
const {
    getProduits,
    getProduitById,
    addProduit,
    updateProduit,
    deleteProduit
} = require('../controllers/produit.controller');

router.get('/', getProduits);
router.get('/:id', getProduitById);
router.post('/', addProduit);
router.put('/:id', updateProduit);
router.delete('/:id', deleteProduit);

module.exports = router;