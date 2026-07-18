const axios = require('axios');

const BASE_URL = 'https://api.hubapi.com';

function client() {
  return axios.create({
    baseURL: BASE_URL,
    headers: {
      Authorization: `Bearer ${process.env.PRIVATE_APP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
  });
}

exports.main = async (context) => {
  const { parameters } = context;
  const { subtaskId } = parameters || {};

  if (!subtaskId) {
    return { statusCode: 400, body: { success: false, error: 'subtaskId é obrigatório' } };
  }

  const hs = client();

  try {
    await hs.delete(`/crm/v3/objects/tasks/${subtaskId}`);
    return { statusCode: 200, body: { success: true } };
  } catch (err) {
    const { response } = err;
    return {
      statusCode: (response && response.status) || 500,
      body: { success: false, error: (response && response.data && response.data.message) || err.message },
    };
  }
};
