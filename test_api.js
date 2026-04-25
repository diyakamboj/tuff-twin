const axios = require('axios');

const BASE_URL = 'http://localhost:8000';

async function test() {
    console.log('🧪 Testing OncaTwin API\n');
    
    try {
        // Test health
        console.log('1. Testing health endpoint...');
        const health = await axios.get(`${BASE_URL}/health`);
        console.log('✅ Health check:', health.data);
        
        // Load profile
        console.log('\n2. Loading patient profile...');
        const profileRes = await axios.post(`${BASE_URL}/profile`, {
            patient_id: 'TNBC_001',
            cancer_subtype: 'Immunomodulatory',
            stage: 'III',
            brca1_mutation: true,
            pd_l1_cps: 25
        });
        
        const sessionId = profileRes.data.session_id;
        console.log('✅ Profile loaded. Session:', sessionId);
        
        // Send message
        console.log('\n3. Sending chat message...');
        const chatRes = await axios.post(`${BASE_URL}/chat`, {
            message: 'What if we add pembrolizumab at month 3?',
            session_id: sessionId
        });
        
        console.log('\n🎯 Intent:', chatRes.data.intent);
        console.log('\n🤖 Response:\n', chatRes.data.response);
        
    } catch (error) {
        console.error('\n❌ ERROR DETAILS:');
        console.error('Status:', error.response?.status);
        console.error('Data:', error.response?.data);
        console.error('Message:', error.message);
    }
}

test();