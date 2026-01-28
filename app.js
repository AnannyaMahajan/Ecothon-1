const API_BASE = 'http://localhost:8000/api';

const severityPalette = {
  low: { color: '#2f8f4e', fill: '#e6f4ec' },
  medium: { color: '#3c7edc', fill: '#e6f0fb' },
  high: { color: '#d16900', fill: '#fff2e4' },
  critical: { color: '#c03535', fill: '#fde8e8' },
};

let trendChart;
let severityChart;
let liveMap;
let liveLayerGroup;
let heatLayer;
let reportMap;
let reportMarker;

// ---------------------------------------------------
// API Calls
// ---------------------------------------------------

async function fetchReports() {
  try {
    const res = await fetch(`${API_BASE}/reports`);
    if (!res.ok) throw new Error('Failed to fetch reports');
    return await res.json();
  } catch (err) {
    console.error(err);
    return [];
  }
}

async function fetchStats() {
  try {
    const res = await fetch(`${API_BASE}/stats`);
    if (!res.ok) throw new Error('Failed to fetch stats');
    return await res.json();
  } catch (err) {
    console.error(err);
    return null;
  }
}

async function submitReport(data) {
  try {
    const res = await fetch(`${API_BASE}/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || 'Failed to submit report');
    }
    return await res.json();
  } catch (err) {
    console.error(err);
    if (err.message.includes('Failed to fetch')) {
      throw new Error('Cannot connect to server. Is the backend running?');
    }
    throw err;
  }
}

async function submitVolunteer(data) {
  const res = await fetch(`${API_BASE}/volunteers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to join');
  return await res.json();
}

// ---------------------------------------------------
// Map Logic
// ---------------------------------------------------

async function initLiveMap() {
  const mapEl = document.getElementById('live-map');
  if (!mapEl) return;

  liveMap = L.map('live-map', { zoomControl: true }).setView([20.5937, 78.9629], 5);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(liveMap);
  liveLayerGroup = L.layerGroup().addTo(liveMap);

  await renderLiveMarkers();
}

async function renderLiveMarkers() {
  if (!liveLayerGroup) return;
  const reports = await fetchReports();

  // Get Filters
  const sevFilter = document.getElementById('filter-severity')?.value || 'all';
  const statusFilter = document.getElementById('filter-status')?.value || 'all';

  // Apply Filters
  const filtered = reports.filter(r => {
    // Severity Filter
    if (sevFilter === 'critical' && r.severity !== 'critical') return false;
    if (sevFilter === 'high' && !['high', 'critical'].includes(r.severity)) return false;

    // Status Filter
    if (statusFilter === 'active' && r.cleaned) return false;
    if (statusFilter === 'cleaned' && !r.cleaned) return false;

    return true;
  });

  liveLayerGroup.clearLayers();

  filtered.forEach((r) => {
    L.circleMarker([r.lat, r.lng], {
      radius: 8,
      fillColor: severityPalette[r.severity]?.color || '#999',
      color: '#fff',
      weight: 1,
      opacity: 1,
      fillOpacity: 0.8
    })
      .addTo(liveLayerGroup)
      .bindPopup(
        `<strong>${r.title || 'Location'}</strong><br/>
         Severity: <span style="color:${severityPalette[r.severity]?.color}">${r.severity.toUpperCase()}</span><br/>
         Status: ${r.cleaned ? '✅ Cleaned' : '⚠️ Active'}`
      );
  });

  // Update Heatmap if active
  if (heatLayer) {
    const heatData = filtered.map((r) => [
      r.lat,
      r.lng,
      { low: 0.3, medium: 0.45, high: 0.7, critical: 1 }[r.severity] || 0.3,
    ]);
    heatLayer.setLatLngs(heatData);
  }
}

function toggleHeatmap() {
  const btn = document.getElementById('toggle-heat');
  if (!btn || !liveMap) return;
  const isOn = btn.dataset.state === 'on';

  if (window.L && !window.L.heatLayer) {
    alert('Heatmap plugin missing. Please check internet connection.');
    return;
  }

  if (isOn) {
    if (heatLayer) liveMap.removeLayer(heatLayer);
    btn.dataset.state = 'off';
    btn.textContent = 'Heatmap: Off';
    btn.style.background = 'transparent';
  } else {
    if (!heatLayer) heatLayer = L.heatLayer([], { radius: 25, blur: 20, maxZoom: 10 });
    heatLayer.addTo(liveMap);
    btn.dataset.state = 'on';
    btn.textContent = 'Heatmap: On';
    btn.style.background = 'rgba(255,255,255,0.1)';
    renderLiveMarkers(); // Refresh data
  }
}

// ---------------------------------------------------
// Dashboard Logic
// ---------------------------------------------------

async function updateDashboard() {
  const totalEl = document.getElementById('card-total');
  if (!totalEl) return;

  const data = await fetchStats();
  if (data) {
    document.getElementById('card-total').textContent = data.total_reports;
    document.getElementById('card-cleaned').textContent = data.cleaned;
    document.getElementById('card-severe').textContent = data.high_critical;
  }

  // Fetch full reports for charts/tables
  const reports = await fetchReports();
  initDashboardCharts(reports);
  updateRecentTable(reports);
}

function updateRecentTable(reports) {
  const tbody = document.getElementById('recent-reports-body');
  if (!tbody) return;

  // Take top 5
  tbody.innerHTML = reports.slice(0, 5).map(r => `
        <tr>
            <td style="color: rgba(255,255,255,0.7);">${r.date}</td>
            <td>${r.title || `${r.lat.toFixed(2)}, ${r.lng.toFixed(2)}`}</td>
            <td><span style="
                padding: 4px 8px; 
                border-radius: 4px; 
                font-size: 11px; 
                background: ${severityPalette[r.severity]?.fill}; 
                color: ${severityPalette[r.severity]?.color};
                font-weight: 700;
            ">${r.severity.toUpperCase()}</span></td>
            <td>${r.cleaned ? '✅' : 'Pending'}</td>
        </tr>
    `).join('');
}

function initDashboardCharts(reports) {
  const trendCanvas = document.getElementById('trend-chart');
  const severityCanvas = document.getElementById('severity-chart');

  if (!trendCanvas || !severityCanvas) return;

  // 1. Prepare Data for Trend (Group reports by Date)
  // Simplified: Last 7 days dummy distribution based on fetched data
  const dateCounts = {};
  reports.forEach(r => {
    // Just grouping by generic date string for simplicity
    // In a real app we'd fill missing dates with 0
    dateCounts[r.date] = (dateCounts[r.date] || 0) + 1;
  });

  const labels = Object.keys(dateCounts).sort().slice(-7); // Last 7 active days
  const dataPoints = labels.map(d => dateCounts[d]);

  const ctxTrend = trendCanvas.getContext('2d');
  let gradient = ctxTrend.createLinearGradient(0, 0, 0, 300);
  gradient.addColorStop(0, 'rgba(30, 199, 166, 0.4)');
  gradient.addColorStop(1, 'rgba(30, 199, 166, 0.0)');

  trendChart = new Chart(ctxTrend, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [{
        label: 'Reports',
        data: dataPoints,
        fill: true,
        backgroundColor: gradient,
        borderColor: '#1ec7a6',
        tension: 0.4,
        pointBackgroundColor: '#0a1a1f',
        pointBorderColor: '#1ec7a6',
        pointBorderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#888" } },
        y: { grid: { color: "rgba(255,255,255,0.05)" }, ticks: { color: "#888", stepSize: 1 } }
      }
    }
  });

  // 2. Prepare Data for Severity (Pie)
  const sevCounts = { low: 0, medium: 0, high: 0, critical: 0 };
  reports.forEach(r => { if (sevCounts[r.severity] !== undefined) sevCounts[r.severity]++ });

  severityChart = new Chart(severityCanvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: ['Low', 'Medium', 'High', 'Critical'],
      datasets: [{
        data: [sevCounts.low, sevCounts.medium, sevCounts.high, sevCounts.critical],
        backgroundColor: ['#2f8f4e', '#3c7edc', '#d16900', '#c03535'],
        borderWidth: 0,
        hoverOffset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'right', labels: { color: '#fff' } }
      },
      cutout: '70%'
    }
  });
}

// ---------------------------------------------------
// Report & Volunteer Forms
// ---------------------------------------------------

function setupForms() {
  // Volunteer Form
  const vForm = document.getElementById('volunteer-form');
  if (vForm) {
    vForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = vForm.querySelector('button');
      const msg = document.getElementById('volunteer-msg');
      const email = document.getElementById('vol-email').value;

      btn.disabled = true;
      btn.textContent = "Signing up...";

      try {
        await submitVolunteer({ email });
        msg.textContent = "Welcome to the team! We'll be in touch.";
        msg.hidden = false;
        vForm.reset();
      } catch (err) {
        msg.textContent = "Something went wrong. Try again.";
        msg.style.color = "#f87171";
        msg.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = "Sign Up";
      }
    });
  }

  // Report Form (Existing Logic with enhancements)
  const gpsBtn = document.getElementById('detect-gps');
  if (gpsBtn) {
    gpsBtn.addEventListener('click', () => {
      if (!navigator.geolocation) {
        alert('Geolocation is not supported by your browser.');
        return;
      }
      gpsBtn.disabled = true;
      gpsBtn.textContent = "...";

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          if (reportMap) {
            reportMap.setView([latitude, longitude], 15);
            setReportMarker(latitude, longitude);
          }
          gpsBtn.textContent = "📍";
          gpsBtn.disabled = false;
        },
        (err) => {
          console.error(err);
          alert("Unable to retrieve location. Please allow location access or ensure you're using HTTPS/Localhost.");
          gpsBtn.textContent = "📍";
          gpsBtn.disabled = false;
        },
        { timeout: 10000 }
      );
    });
  }
}

// ---------------------------------------------------
// Initialization
// ---------------------------------------------------

document.addEventListener('DOMContentLoaded', () => {
  // Common
  setupForms();

  // Page Specific
  if (document.getElementById('live-map')) {
    initLiveMap();
    document.getElementById('toggle-heat')?.addEventListener('click', toggleHeatmap);
    document.getElementById('filter-severity')?.addEventListener('change', renderLiveMarkers);
    document.getElementById('filter-status')?.addEventListener('change', renderLiveMarkers);
  }

  if (document.getElementById('card-total')) {
    updateDashboard();
  }

  if (document.getElementById('report-map')) {
    setupReportMap(); // From previous implementation, assumed global or re-included
    setupReportFlow(); // From previous implementation
  }
});

// Helper re-definitions if needed for report.html which was kept mostly same
function setupReportMap() {
  const el = document.getElementById('report-map');
  if (!el) return;
  reportMap = L.map('report-map').setView([20.5937, 78.9629], 4);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(reportMap);
  reportMap.on('click', e => setReportMarker(e.latlng.lat, e.latlng.lng));
}

function setReportMarker(lat, lng) {
  if (reportMarker) reportMarker.setLatLng([lat, lng]);
  else reportMarker = L.marker([lat, lng], { draggable: true }).addTo(reportMap);

  const input = document.getElementById('location');
  if (input) input.value = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function setupReportFlow() {
  const form = document.getElementById('report-form');
  if (!form) return;

  // Listeners for AI logic
  const photoInput = document.getElementById('photo');
  const descInput = document.getElementById('description');

  const runAI = () => {
    // Mock AI again
    const severity = ['low', 'medium', 'high', 'critical'][Math.floor(Math.random() * 4)] || 'low';
    displayAIResults('Analyzing...', 'Analyzing...', severity);
  };

  photoInput?.addEventListener('change', runAI);
  descInput?.addEventListener('input', () => { if (descInput.value.length > 5) runAI() });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const loc = document.getElementById('location').value;
    const coords = loc.split(',').map(s => parseFloat(s));

    await submitReport({
      lat: coords[0] || 0,
      lng: coords[1] || 0,
      title: "Report",
      date: document.getElementById('date').value,
      severity: "high", // Mocked severity to send
      description: descInput.value,
      cleaned: false
    }).then(res => {
      // Show Modal
      const modal = document.getElementById('submission-modal');
      if (modal) {
        modal.classList.remove('hidden');

        // Populate
        document.getElementById('res-id').textContent = `#${res.id}`;
        document.getElementById('res-loc').textContent = `${res.lat.toFixed(4)}, ${res.lng.toFixed(4)}`;
        document.getElementById('res-date').textContent = res.date;
        document.getElementById('res-sev').textContent = res.severity.toUpperCase();
        document.getElementById('res-desc').textContent = res.description;

        // Handle Buttons
        document.getElementById('close-modal').onclick = () => {
          modal.classList.add('hidden');
          form.reset();
        };
        document.getElementById('btn-new-report').onclick = () => {
          modal.classList.add('hidden');
          form.reset();
        };
        document.getElementById('btn-view-map').onclick = () => {
          window.location.href = 'map.html';
        };
      } else {
        alert('Report Submitted Successfully!');
        window.location.href = 'map.html';
      }
    });
  });
}

function displayAIResults(vision, text, combined) {
  const label = document.getElementById('ai-label');
  if (label) label.textContent = `AI Severity Estimate: ${combined.toUpperCase()}`;
}
