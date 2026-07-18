const axios = require('axios');

const BASE_URL = 'https://api.hubapi.com';

// HubSpot-defined association type IDs (verified against the portal via /crm/v4/associations/{from}/{to}/labels)
const ASSOCIATION_TYPES = {
  PROJECT_TO_TASK: 1246,
  SERVICE_TO_TASK: 852,
};

function client() {
  return axios.create({
    baseURL: BASE_URL,
    headers: {
      Authorization: `Bearer ${process.env.PRIVATE_APP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
  });
}

const TASK_PROPERTIES = ['hs_task_subject', 'horas_orcadas', 'horas_totais', 'saldo_horas'];

async function fetchAssociatedTaskIds(hs, objectTypeId, objectId, expectedAssociationTypeId) {
  const { data } = await hs.get(`/crm/v4/objects/${objectTypeId}/${objectId}/associations/tasks`);
  return (data.results || [])
    .filter((r) => (r.associationTypes || []).some((t) => t.typeId === expectedAssociationTypeId))
    .map((r) => r.toObjectId);
}

async function batchReadTasks(hs, ids, properties) {
  if (ids.length === 0) return [];
  const { data } = await hs.post('/crm/v3/objects/tasks/batch/read', {
    properties,
    inputs: ids.map((id) => ({ id: String(id) })),
  });
  return data.results || [];
}

exports.main = async (context) => {
  const { parameters } = context;
  const { objectTypeId, objectId } = parameters || {};

  if (!objectTypeId || !objectId) {
    return { statusCode: 400, body: { success: false, error: 'objectTypeId e objectId são obrigatórios' } };
  }

  const parentAssociationTypeId =
    objectTypeId === '0-970' ? ASSOCIATION_TYPES.PROJECT_TO_TASK
    : objectTypeId === '0-162' ? ASSOCIATION_TYPES.SERVICE_TO_TASK
    : null;

  if (!parentAssociationTypeId) {
    return { statusCode: 400, body: { success: false, error: `objectTypeId desconhecido: ${objectTypeId}` } };
  }

  const hs = client();

  try {
    const taskIds = await fetchAssociatedTaskIds(hs, objectTypeId, objectId, parentAssociationTypeId);
    const demandas = await batchReadTasks(hs, taskIds, TASK_PROPERTIES);

    // Session-level detail (Subtasks) is no longer fetched here — it's lazy-loaded per
    // Demanda by app_function_get_task_sessions, only when its accordion is expanded.
    // This keeps this call's cost at 2 requests total regardless of how many Demandas exist.
    const tasks = demandas.map((r) => {
      // HubSpot's rollup returns empty (not 0) when there are no associated Subtasks yet,
      // which then propagates as empty through horas_totais/saldo_horas — normalize here
      // instead of trusting those possibly-empty calculated properties directly.
      const horasOrcadas = r.properties.horas_orcadas !== null && r.properties.horas_orcadas !== undefined
        ? Number(r.properties.horas_orcadas)
        : null;
      const horasTotais = r.properties.horas_totais !== null && r.properties.horas_totais !== undefined
        ? Number(r.properties.horas_totais)
        : 0;
      return {
        id: r.id,
        name: r.properties.hs_task_subject || '(sem nome)',
        horasOrcadas,
        horasTotais,
        saldoHoras: horasOrcadas !== null ? horasOrcadas - horasTotais : null,
      };
    });

    return { statusCode: 200, body: { success: true, tasks } };
  } catch (err) {
    const { response } = err;
    return {
      statusCode: (response && response.status) || 500,
      body: { success: false, error: (response && response.data && response.data.message) || err.message },
    };
  }
};
