const canvas = document.getElementById('fieldCanvas');
const ctx = canvas.getContext('2d');

window.onerror = function (msg, url, line, col, error) {
    const div = document.getElementById('error-log');
    if (div) {
        div.style.display = 'block';
        div.innerHTML += `Error: ${msg} at line ${line}:${col}<br>`;
    }
    console.error(msg, error);
};

// Check for critical elements
if (!canvas) throw new Error("Canvas not found");
if (!document.getElementById('q1-x')) throw new Error("q1-x input not found");

// State
const state = {
    q1: { x: 30, y: 50, q: -10 },
    q2: { x: 70, y: 50, q: 10 },
    showLines: false,
    activeView: '2d', // '2d' or '3d'
    zScale: 1.0,
    maxPotential: 500,
    showTooltip: false,
    showSpikesX: false,
    showSpikesY: false,
    showContours: false,
    showGrid: true,
    showLabels: true,
    colorTheme: 'inferno-std',
    bgTheme: 'slate'
};

// Configuration
const GRID_SPACING = 30; // Pixel spacing between arrows
const ARROW_MAX_LENGTH = 60;
const COULOMB_K = 5000; // Scaling factor for visualization
const STEP_SIZE = 5; // Step size for field line integration
const MAX_STEPS = 500; // Max integration steps

function resizeCanvas() {
    // canvas-containerを取得（canvas.parentElement.parentElementは.view-content -> .canvas-container）
    const canvasContainer = document.querySelector('.canvas-container');
    if (!canvasContainer) {
        console.error('canvas-container not found');
        return;
    }

    const rect = canvasContainer.getBoundingClientRect();

    canvas.width = rect.width;
    canvas.height = rect.height;

    console.log(`Resized canvas to ${canvas.width}x${canvas.height}`);

    // 再描画（activeViewに応じて）
    if (state.activeView === '3d') {
        drawPotential3D();
    } else {
        draw();
    }
}

function getFieldAt(x, y) {
    let Ex = 0;
    let Ey = 0;

    // Calculate contribution from Charge 1
    // Canvas coords are (0,0) at top-left.
    // Normalized charge coords (0-100) -> Screen coords
    const x1 = (state.q1.x / 100) * canvas.width;
    const y1 = (state.q1.y / 100) * canvas.height;

    let dx1 = x - x1;
    let dy1 = y - y1;
    let r1sq = dx1 * dx1 + dy1 * dy1;
    let r1 = Math.sqrt(r1sq);

    if (r1 > 5) { // Avoid singularity
        let E1 = (COULOMB_K * state.q1.q) / r1sq;
        Ex += E1 * (dx1 / r1);
        Ey += E1 * (dy1 / r1);
    }

    // Calculate contribution from Charge 2
    const x2 = (state.q2.x / 100) * canvas.width;
    const y2 = (state.q2.y / 100) * canvas.height;

    let dx2 = x - x2;
    let dy2 = y - y2;
    let r2sq = dx2 * dx2 + dy2 * dy2;
    let r2 = Math.sqrt(r2sq);

    if (r2 > 5) {
        let E2 = (COULOMB_K * state.q2.q) / r2sq;
        Ex += E2 * (dx2 / r2);
        Ey += E2 * (dy2 / r2);
    }

    return { Ex, Ey };
}

function drawArrow(x, y, Ex, Ey) {
    const magnitude = Math.sqrt(Ex * Ex + Ey * Ey);
    if (magnitude < 0.1) return;

    // Scale arrow length for visualization
    // Logarithmic scaling works well for field strengths that vary wildly
    let length = Math.min(ARROW_MAX_LENGTH, Math.log(magnitude + 1) * 10);

    const angle = Math.atan2(Ey, Ex);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Color based on field strength
    const intensity = Math.min(1, magnitude / 10);
    ctx.strokeStyle = `rgba(88, 166, 255, ${0.3 + intensity * 0.7})`;
    ctx.lineWidth = 1 + intensity;

    ctx.beginPath();
    ctx.moveTo(-length / 2, 0);
    ctx.lineTo(length / 2, 0);
    // Arrowhead
    ctx.lineTo(length / 2 - 4, -3);
    ctx.moveTo(length / 2, 0);
    ctx.lineTo(length / 2 - 4, 3);
    ctx.stroke();

    ctx.restore();
}

function drawCharge(xPercent, yPercent, q) {
    const x = (xPercent / 100) * canvas.width;
    const y = (yPercent / 100) * canvas.height;
    const radius = 12 + Math.abs(q) * 0.2;

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);

    if (q > 0) {
        ctx.fillStyle = 'rgba(255, 107, 107, 0.2)'; // Red glow
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.6, 0, Math.PI * 2);
        ctx.fillStyle = '#ff6b6b';
        ctx.fill();
        ctx.fillStyle = 'white';
        ctx.font = 'bold 12px Inter';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('+', x, y);
    } else if (q < 0) {
        ctx.fillStyle = 'rgba(77, 171, 247, 0.2)'; // Blue glow
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.6, 0, Math.PI * 2);
        ctx.fillStyle = '#4dabf7';
        ctx.fill();
        ctx.fillStyle = 'white';
        ctx.font = 'bold 12px Inter';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('-', x, y);
    } else {
        ctx.fillStyle = '#30363d'; // Neutral
        ctx.fill();
    }
}

// Field Line Tracing
function drawLineFrom(startX, startY, chargeSign) {
    ctx.beginPath();
    ctx.moveTo(startX, startY);

    let x = startX;
    let y = startY;

    // Line color matches charge color
    ctx.strokeStyle = chargeSign > 0 ? 'rgba(255, 107, 107, 0.5)' : 'rgba(77, 171, 247, 0.5)';
    ctx.lineWidth = 1.5;

    for (let i = 0; i < MAX_STEPS; i++) {
        const field = getFieldAt(x, y);
        const Ex = field.Ex;
        const Ey = field.Ey;

        const magnitude = Math.sqrt(Ex * Ex + Ey * Ey);
        if (magnitude === 0) break;

        // Normalize direction
        let dirX = Ex / magnitude;
        let dirY = Ey / magnitude;

        x += dirX * STEP_SIZE;
        y += dirY * STEP_SIZE;

        ctx.lineTo(x, y);

        // Stop if out of bounds
        if (x < 0 || x > canvas.width || y < 0 || y > canvas.height) break;

        // Stop if close to another charge
        const x1 = (state.q1.x / 100) * canvas.width;
        const y1 = (state.q1.y / 100) * canvas.height;
        if ((x - x1) ** 2 + (y - y1) ** 2 < 100 && i > 10) break;

        const x2 = (state.q2.x / 100) * canvas.width;
        const y2 = (state.q2.y / 100) * canvas.height;
        if ((x - x2) ** 2 + (y - y2) ** 2 < 100 && i > 10) break;
    }
    ctx.stroke();
}

function drawFieldLines() {
    // Start lines from positive charges
    const charges = [state.q1, state.q2];

    charges.forEach(charge => {
        if (charge.q > 0) {
            const cx = (charge.x / 100) * canvas.width;
            const cy = (charge.y / 100) * canvas.height;
            const radius = 20;
            const numLines = Math.max(4, Math.floor(Math.abs(charge.q) * 0.8)); // Proportional to charge

            for (let i = 0; i < numLines; i++) {
                const angle = (Math.PI * 2 * i) / numLines;
                const startX = cx + Math.cos(angle) * radius;
                const startY = cy + Math.sin(angle) * radius;
                drawLineFrom(startX, startY, 1);
            }
        }
    });
}

// 3D Potential Graph
function drawPotential3D() {
    if (state.activeView !== '3d') return;

    // Increased resolution for smoother mesh
    const xSteps = 100;
    const ySteps = 100;
    const zData = [];

    // Increased resolution for smoother mouse tracking (spikes)
    const RESOLUTION = 200;

    // Generate axis values (0 to 100)
    const axisValues = [];
    for (let i = 0; i <= RESOLUTION; i++) {
        axisValues.push((i / RESOLUTION) * 100);
    }

    for (let i = 0; i <= RESOLUTION; i++) {
        const y = (i / RESOLUTION) * canvas.height;
        const row = [];
        for (let j = 0; j <= RESOLUTION; j++) {
            const x = (j / RESOLUTION) * canvas.width;

            let V = 0;

            // Charge 1
            const x1 = (state.q1.x / 100) * canvas.width;
            const y1 = (state.q1.y / 100) * canvas.height;
            let r1 = Math.sqrt((x - x1) ** 2 + (y - y1) ** 2);
            r1 = Math.max(r1, 5);
            V += (COULOMB_K * state.q1.q) / r1;

            // Charge 2
            const x2 = (state.q2.x / 100) * canvas.width;
            const y2 = (state.q2.y / 100) * canvas.height;
            let r2 = Math.sqrt((x - x2) ** 2 + (y - y2) ** 2);
            r2 = Math.max(r2, 5);
            V += (COULOMB_K * state.q2.q) / r2;

            // Cap V for better visualization (configurable cap)
            const maxV = state.maxPotential;
            V = Math.max(-maxV, Math.min(maxV, V));

            row.push(V);
        }
        zData.push(row);
    }

    // Find min and max potential values
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < zData.length; i++) {
        for (let j = 0; j < zData[i].length; j++) {
            if (zData[i][j] < minV) minV = zData[i][j];
            if (zData[i][j] > maxV) maxV = zData[i][j];
        }
    }
    console.log('Zero-Center Debug:', { minV, maxV });

    // Determine Colorscale and Range
    let currentColorscale;
    let cmin, cmax;

    // Default cmin/cmax to actual data range
    cmin = minV;
    cmax = maxV;

    if (minV >= 0) {
        // All positive: white -> red
        // Force range to start at 0
        cmin = 0;
        // cmax is actual max
        currentColorscale = [
            [0.0, '#ffffff'], // White at 0
            [1.0, '#ff0000']  // Red at Max
        ];
    } else if (maxV <= 0) {
        // All negative: blue -> white
        // Force range to end at 0
        cmax = 0;
        // cmin is actual min
        currentColorscale = [
            [0.0, '#0000ff'], // Blue at Min
            [1.0, '#ffffff']  // White at 0
        ];
    } else {
        // Mixed: blue -> white -> red
        // Use actual min and max
        // Calculate where 0 is in the range [0, 1]
        const range = maxV - minV;
        const zeroPoint = range === 0 ? 0.5 : Math.abs(minV) / range;

        currentColorscale = [
            [0.0, '#0000ff'],      // Blue at Min
            [zeroPoint, '#ffffff'], // White at 0
            [1.0, '#ff0000']       // Red at Max
        ];
    }
    console.log('Colorscale Config:', {
        cmin, cmax,
        case: (minV >= 0) ? 'Positive' : (maxV <= 0) ? 'Negative' : 'Mixed',
        colorscale: currentColorscale
    });

    const data = [{
        z: zData,
        x: axisValues,
        y: axisValues,
        type: 'surface',
        contours: {
            z: {
                show: false, // Hide static contours
                usecolormap: false,
                highlightcolor: "#00cc00", // Green for dynamic ring
                highlight: state.showContours, // Toggle dynamic Z-highlight
                project: { z: false }
            },
            x: {
                show: false,
                highlight: state.showSpikesX,
                highlightcolor: "#000000", // Black for spikes
                project: { x: false }
            },
            y: {
                show: false,
                highlight: state.showSpikesY,
                highlightcolor: "#000000", // Black for spikes
                project: { y: false }
            }
        },
        colorscale: currentColorscale,
        cmin: cmin,
        cmax: cmax,
        autocolorscale: false,
        reversescale: false
    }];

    // Preserve camera position if plot exists
    let camera = { eye: { x: -2.0, y: -2.0, z: 1.0 } };
    try {
        const existingPlot = document.getElementById('potentialGraph');
        if (existingPlot && existingPlot.layout && existingPlot.layout.scene && existingPlot.layout.scene.camera) {
            camera = existingPlot.layout.scene.camera;
        }
    } catch (e) {
        console.warn('Could not preserve camera:', e);
    }

    const layout = {
        title: 'Electric Potential Distribution',
        autosize: true,
        margin: {
            l: 0, r: 0, b: 0, t: 30, pad: 0
        },
        scene: {
            viewport: { width: 500, height: 500 },
            aspectratio: { x: 1, y: 1, z: 0.6 * state.zScale },

            xaxis: {
                showspikes: false,
                showgrid: state.showGrid,
                zeroline: state.showGrid,
                showticklabels: state.showLabels,
                gridcolor: '#666',
                gridwidth: 2,
                zerolinecolor: '#666',
                zerolinewidth: 2
            },
            yaxis: {
                showspikes: false,
                showgrid: state.showGrid,
                zeroline: state.showGrid,
                showticklabels: state.showLabels,
                gridcolor: '#666',
                gridwidth: 2,
                zerolinecolor: '#666',
                zerolinewidth: 2
            },
            zaxis: {
                showspikes: false,
                showgrid: state.showGrid,
                zeroline: state.showGrid,
                showticklabels: state.showLabels,
                gridcolor: '#666',
                gridwidth: 2,
                zerolinecolor: '#666',
                zerolinewidth: 2
            },

            camera: camera
        },
        paper_bgcolor: state.bgTheme === 'midnight' ? '#02040a' :
            state.bgTheme === 'slate' ? '#161b22' :
                state.bgTheme === 'black' ? '#000000' : '#0d1117',
        plot_bgcolor: state.bgTheme === 'midnight' ? '#02040a' :
            state.bgTheme === 'slate' ? '#161b22' :
                state.bgTheme === 'black' ? '#000000' : '#0d1117',
        font: {
            family: 'Inter, sans-serif',
            color: '#e6edf3'
        },
        hovermode: state.showTooltip ? 'closest' : false
    };

    const config = { responsive: true, displayModeBar: false };

    Plotly.react('potentialGraph', data, layout, config);
}


function draw() {
    if (state.activeView === '3d') {
        drawPotential3D();
        return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (state.showLines) {
        drawFieldLines();
    } else {
        // 1. Draw Field Arrows
        for (let x = GRID_SPACING / 2; x < canvas.width; x += GRID_SPACING) {
            for (let y = GRID_SPACING / 2; y < canvas.height; y += GRID_SPACING) {
                const field = getFieldAt(x, y);
                drawArrow(x, y, field.Ex, field.Ey);
            }
        }
    }

    // 2. Draw Charges
    drawCharge(state.q1.x, state.q1.y, state.q1.q);
    drawCharge(state.q2.x, state.q2.y, state.q2.q);
}

// Drag and Drop State
let isDragging = false;
let draggedCharge = null; // 'q1' or 'q2'

function getMousePos(evt) {
    const rect = canvas.getBoundingClientRect();
    return {
        x: evt.clientX - rect.left,
        y: evt.clientY - rect.top
    };
}

function updateSliders() {
    if (draggedCharge === 'q1') {
        document.getElementById('q1-x').value = state.q1.x;
        document.getElementById('q1-y').value = state.q1.y;
        document.getElementById('val-q1-x').textContent = Math.round(state.q1.x);
        document.getElementById('val-q1-y').textContent = Math.round(state.q1.y);
    } else if (draggedCharge === 'q2') {
        document.getElementById('q2-x').value = state.q2.x;
        document.getElementById('q2-y').value = state.q2.y;
        document.getElementById('val-q2-x').textContent = Math.round(state.q2.x);
        document.getElementById('val-q2-y').textContent = Math.round(state.q2.y);
    }
}

canvas.addEventListener('mousedown', (e) => {
    const pos = getMousePos(e);

    // Check if clicked near charge 1
    const x1 = (state.q1.x / 100) * canvas.width;
    const y1 = (state.q1.y / 100) * canvas.height;
    const dx1 = pos.x - x1;
    const dy1 = pos.y - y1;

    // Check if clicked near charge 2
    const x2 = (state.q2.x / 100) * canvas.width;
    const y2 = (state.q2.y / 100) * canvas.height;
    const dx2 = pos.x - x2;
    const dy2 = pos.y - y2;

    const hitRadius = 20;

    if (dx1 * dx1 + dy1 * dy1 < hitRadius * hitRadius) {
        isDragging = true;
        draggedCharge = 'q1';
    } else if (dx2 * dx2 + dy2 * dy2 < hitRadius * hitRadius) {
        isDragging = true;
        draggedCharge = 'q2';
    }
});

canvas.addEventListener('mousemove', (e) => {
    // This handler is for DRAGGING
    if (!isDragging || !draggedCharge) return;

    const pos = getMousePos(e);

    // Convert screen coords back to 0-100 percentage
    let newX = (pos.x / canvas.width) * 100;
    let newY = (pos.y / canvas.height) * 100;

    // Clamp values
    newX = Math.max(0, Math.min(100, newX));
    newY = Math.max(0, Math.min(100, newY));

    state[draggedCharge].x = newX;
    state[draggedCharge].y = newY;

    updateSliders();
    draw();
});

function stopDragging() {
    isDragging = false;
    draggedCharge = null;
}

canvas.addEventListener('mouseup', stopDragging);
canvas.addEventListener('mouseleave', stopDragging);

// Event Listeners
window.addEventListener('resize', resizeCanvas);

function bindInput(id, obj, key) {
    const el = document.getElementById(id);
    const spanId = 'val-' + id;
    const span = document.getElementById(spanId);

    el.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        obj[key] = val;
        if (span) span.textContent = val;
        draw();
    });
}

bindInput('q1-x', state.q1, 'x');
bindInput('q1-y', state.q1, 'y');
bindInput('q1-q', state.q1, 'q');
bindInput('q2-x', state.q2, 'x');
bindInput('q2-y', state.q2, 'y');
bindInput('q2-q', state.q2, 'q');

document.getElementById('show-lines').addEventListener('change', (e) => {
    state.showLines = e.target.checked;
    draw();
});

document.getElementById('z-scale').addEventListener('input', (e) => {
    state.zScale = parseFloat(e.target.value);
    drawPotential3D();
});

document.getElementById('max-potential').addEventListener('input', (e) => {
    state.maxPotential = parseInt(e.target.value);
    drawPotential3D();
});

document.getElementById('show-tooltip').addEventListener('change', (e) => {
    state.showTooltip = e.target.checked;
    drawPotential3D();
});

document.getElementById('show-spikes-x').addEventListener('change', (e) => {
    state.showSpikesX = e.target.checked;
    drawPotential3D();
});

document.getElementById('show-spikes-y').addEventListener('change', (e) => {
    state.showSpikesY = e.target.checked;
    drawPotential3D();
});

document.getElementById('show-contours').addEventListener('change', (e) => {
    state.showContours = e.target.checked;
    drawPotential3D();
});

document.getElementById('show-grid').addEventListener('change', (e) => {
    state.showGrid = e.target.checked;
    drawPotential3D();
});

document.getElementById('show-labels').addEventListener('change', (e) => {
    state.showLabels = e.target.checked;
    drawPotential3D();
});

function updateBackground() {
    let color = '#0d1117'; // default
    if (state.bgTheme === 'midnight') color = '#02040a';
    if (state.bgTheme === 'slate') color = '#161b22';
    if (state.bgTheme === 'black') color = '#000000';

    document.body.style.backgroundColor = color;
}

// Add cursor style for charges
canvas.addEventListener('mousemove', (e) => {
    if (isDragging) return;

    const pos = getMousePos(e);
    const x1 = (state.q1.x / 100) * canvas.width;
    const y1 = (state.q1.y / 100) * canvas.height;
    const x2 = (state.q2.x / 100) * canvas.width;
    const y2 = (state.q2.y / 100) * canvas.height;

    const hitRadius = 20;

    const dist1 = (pos.x - x1) ** 2 + (pos.y - y1) ** 2;
    const dist2 = (pos.x - x2) ** 2 + (pos.y - y2) ** 2;

    if (dist1 < hitRadius ** 2 || dist2 < hitRadius ** 2) {
        canvas.style.cursor = 'grab';
    } else {
        canvas.style.cursor = 'default';
    }
});

canvas.addEventListener('mousedown', () => {
    if (canvas.style.cursor === 'grab') {
        canvas.style.cursor = 'grabbing';
    }
});

canvas.addEventListener('mouseup', () => {
    if (canvas.style.cursor === 'grabbing') {
        canvas.style.cursor = 'grab';
    }
});


// Init
function init() {
    console.log("Initializing...");
    resizeCanvas();
    updateBackground();

    // Safety check for layout
    if (canvas.width === 0 || canvas.height === 0) {
        console.warn("Canvas has 0 size, retrying in 100ms...");
        setTimeout(init, 100);
    } else {
        console.log(`Canvas sized to ${canvas.width}x${canvas.height}`);
        draw();
    }
}

// Run init immediately and on load to be safe
init();
window.addEventListener('load', init);

// Tab Switching logic
document.querySelectorAll('.view-tab').forEach(tab => {
    tab.addEventListener('click', (e) => {
        const view = e.target.dataset.view;
        state.activeView = view;

        // Update tabs
        document.querySelectorAll('.view-tab').forEach(t => t.classList.remove('active'));
        e.target.classList.add('active');

        // Update content visibility
        document.querySelectorAll('.view-content').forEach(c => c.classList.remove('active'));
        document.getElementById(`view-${view}`).classList.add('active');

        if (view === '3d') {
            drawPotential3D();
        } else {
            draw();
        }
    });
});
