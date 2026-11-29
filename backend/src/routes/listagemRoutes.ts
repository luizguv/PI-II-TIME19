/*
 * Autor: Leonardo Gambaroni Alves
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Registro da rota de listagem de demandas da API.
 */

import { Router } from 'express';
import { listDemands } from '../controllers/listagemController';

const router = Router();

// Registra a rota GET /demandas, recebendo filtros, busca e ordenação pela query da URL.
router.get('/demandas', listDemands);

export default router;
