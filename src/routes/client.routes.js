const express = require('express');
const router = express.Router();
const {
    getClients,
    getClientById,
    addClient,
    updateClient,
    deleteClient
} = require('../controllers/client.controller');

router.get('/', getClients);
router.get('/:id', getClientById);
router.post('/', addClient);
router.put('/:id', updateClient);
router.delete('/:id', deleteClient);

module.exports = router;