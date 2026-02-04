/**
 * Polygon Walker - GPS-based polygon drawing app
 * Uses Leaflet.js for mapping and the Geolocation API for tracking
 */

class PolygonWalker {
    constructor() {
        // State
        this.isTracking = false;
        this.watchId = null;
        this.points = [];
        this.totalDistance = 0;
        
        // Map layers
        this.map = null;
        this.currentMarker = null;
        this.accuracyCircle = null;
        this.pathLine = null;
        this.polygon = null;
        this.pointMarkers = [];
        
        // Settings
        this.autoFollow = true;
        this.showPath = true;
        this.minAccuracy = 50; // meters - ignore readings with worse accuracy
        this.minDistance = 3;  // meters - minimum distance to add a new point
        
        // DOM Elements
        this.elements = {
            startBtn: document.getElementById('startBtn'),
            stopBtn: document.getElementById('stopBtn'),
            clearBtn: document.getElementById('clearBtn'),
            closePolygonBtn: document.getElementById('closePolygonBtn'),
            autoFollow: document.getElementById('autoFollow'),
            showPath: document.getElementById('showPath'),
            pointCount: document.getElementById('pointCount'),
            totalDistance: document.getElementById('totalDistance'),
            accuracy: document.getElementById('accuracy'),
            statusIndicator: document.getElementById('statusIndicator'),
            toast: document.getElementById('toast')
        };
        
        this.init();
    }
    
    init() {
        this.initMap();
        this.bindEvents();
        this.checkGeolocationSupport();
    }
    
    initMap() {
        // Initialize map with a default view
        this.map = L.map('map', {
            zoomControl: true,
            attributionControl: true
        }).setView([20.5937, 78.9629], 5); // Default to India
        
        // Add tile layer with dark theme
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
            subdomains: 'abcd',
            maxZoom: 20
        }).addTo(this.map);
        
        // Initialize empty path line
        this.pathLine = L.polyline([], {
            color: '#6366f1',
            weight: 4,
            opacity: 0.8,
            lineCap: 'round',
            lineJoin: 'round'
        }).addTo(this.map);
        
        // Initialize empty polygon
        this.polygon = L.polygon([], {
            color: '#a855f7',
            weight: 3,
            fillColor: '#6366f1',
            fillOpacity: 0.3,
            dashArray: '10, 10'
        }).addTo(this.map);
        
        // Try to get initial location
        this.getCurrentLocation();
    }
    
    bindEvents() {
        this.elements.startBtn.addEventListener('click', () => this.startTracking());
        this.elements.stopBtn.addEventListener('click', () => this.stopTracking());
        this.elements.clearBtn.addEventListener('click', () => this.clearAll());
        this.elements.closePolygonBtn.addEventListener('click', () => this.closePolygon());
        
        this.elements.autoFollow.addEventListener('change', (e) => {
            this.autoFollow = e.target.checked;
        });
        
        this.elements.showPath.addEventListener('change', (e) => {
            this.showPath = e.target.checked;
            if (this.showPath) {
                this.pathLine.addTo(this.map);
            } else {
                this.map.removeLayer(this.pathLine);
            }
        });
        
        // Allow manual point addition by clicking on map
        this.map.on('click', (e) => {
            if (!this.isTracking) {
                this.addPoint(e.latlng.lat, e.latlng.lng, null, true);
            }
        });
    }
    
    checkGeolocationSupport() {
        if (!('geolocation' in navigator)) {
            this.showToast('Geolocation is not supported by your browser', 'error');
            this.elements.startBtn.disabled = true;
            return false;
        }
        return true;
    }
    
    getCurrentLocation() {
        if (!this.checkGeolocationSupport()) return;
        
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const { latitude, longitude, accuracy } = position.coords;
                this.updateCurrentPosition(latitude, longitude, accuracy);
                this.map.setView([latitude, longitude], 17);
            },
            (error) => {
                console.warn('Could not get initial location:', error.message);
                this.showToast('Tap the map to add points manually', 'info');
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 0
            }
        );
    }
    
    startTracking() {
        if (!this.checkGeolocationSupport()) return;
        
        this.isTracking = true;
        this.updateUI();
        this.setStatus('tracking', 'Tracking');
        this.showToast('GPS tracking started - start walking!', 'success');
        
        // Request high accuracy location updates
        this.watchId = navigator.geolocation.watchPosition(
            (position) => this.handlePositionUpdate(position),
            (error) => this.handlePositionError(error),
            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 0
            }
        );
    }
    
    stopTracking() {
        if (this.watchId !== null) {
            navigator.geolocation.clearWatch(this.watchId);
            this.watchId = null;
        }
        
        this.isTracking = false;
        this.updateUI();
        this.setStatus('ready', 'Stopped');
        this.showToast('Tracking stopped', 'info');
    }
    
    handlePositionUpdate(position) {
        const { latitude, longitude, accuracy } = position.coords;
        
        // Update current position marker
        this.updateCurrentPosition(latitude, longitude, accuracy);
        
        // Update accuracy display
        this.elements.accuracy.textContent = `${Math.round(accuracy)} m`;
        
        // Check if accuracy is good enough
        if (accuracy > this.minAccuracy) {
            this.setStatus('tracking', 'Low accuracy');
            return;
        }
        
        this.setStatus('tracking', 'Tracking');
        
        // Check if we've moved enough to add a new point
        if (this.points.length > 0) {
            const lastPoint = this.points[this.points.length - 1];
            const distance = this.calculateDistance(
                lastPoint.lat, lastPoint.lng,
                latitude, longitude
            );
            
            if (distance < this.minDistance) {
                return; // Haven't moved enough
            }
        }
        
        // Add the point
        this.addPoint(latitude, longitude, accuracy);
        
        // Auto-follow if enabled
        if (this.autoFollow) {
            this.map.panTo([latitude, longitude]);
        }
    }
    
    handlePositionError(error) {
        this.setStatus('error', 'GPS Error');
        
        let message;
        switch (error.code) {
            case error.PERMISSION_DENIED:
                message = 'Location access denied. Please enable GPS.';
                this.stopTracking();
                break;
            case error.POSITION_UNAVAILABLE:
                message = 'Location unavailable. Move to an open area.';
                break;
            case error.TIMEOUT:
                message = 'Location request timed out. Retrying...';
                break;
            default:
                message = 'An unknown GPS error occurred.';
        }
        
        this.showToast(message, 'error');
    }
    
    updateCurrentPosition(lat, lng, accuracy) {
        const latlng = [lat, lng];
        
        // Update or create current position marker
        if (this.currentMarker) {
            this.currentMarker.setLatLng(latlng);
        } else {
            const markerIcon = L.divIcon({
                className: 'current-location-marker',
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            });
            
            this.currentMarker = L.marker(latlng, { icon: markerIcon })
                .addTo(this.map);
        }
        
        // Update or create accuracy circle
        if (accuracy) {
            if (this.accuracyCircle) {
                this.accuracyCircle.setLatLng(latlng);
                this.accuracyCircle.setRadius(accuracy);
            } else {
                this.accuracyCircle = L.circle(latlng, {
                    radius: accuracy,
                    color: '#6366f1',
                    fillColor: '#6366f1',
                    fillOpacity: 0.1,
                    weight: 1
                }).addTo(this.map);
            }
        }
    }
    
    addPoint(lat, lng, accuracy, isManual = false) {
        const point = {
            lat,
            lng,
            accuracy,
            timestamp: Date.now(),
            isManual
        };
        
        // Calculate distance from last point
        if (this.points.length > 0) {
            const lastPoint = this.points[this.points.length - 1];
            const distance = this.calculateDistance(
                lastPoint.lat, lastPoint.lng,
                lat, lng
            );
            this.totalDistance += distance;
        }
        
        this.points.push(point);
        
        // Add marker for the point
        const marker = L.circleMarker([lat, lng], {
            radius: 6,
            color: '#ffffff',
            fillColor: isManual ? '#f59e0b' : '#22c55e',
            fillOpacity: 1,
            weight: 2
        }).addTo(this.map);
        
        marker.bindPopup(`Point ${this.points.length}<br>
            ${isManual ? '(Manual)' : `Accuracy: ${Math.round(accuracy)}m`}`);
        
        this.pointMarkers.push(marker);
        
        // Update path line
        this.pathLine.addLatLng([lat, lng]);
        
        // Update polygon preview (without closing it)
        this.polygon.setLatLngs(this.points.map(p => [p.lat, p.lng]));
        
        // Update stats
        this.updateStats();
        
        // Enable close polygon button if we have enough points
        if (this.points.length >= 3) {
            this.elements.closePolygonBtn.disabled = false;
        }
    }
    
    closePolygon() {
        if (this.points.length < 3) {
            this.showToast('Need at least 3 points to close a polygon', 'error');
            return;
        }
        
        // Update polygon to show closed shape
        const closedPoints = this.points.map(p => [p.lat, p.lng]);
        this.polygon.setLatLngs(closedPoints);
        this.polygon.setStyle({
            dashArray: null,
            fillOpacity: 0.4
        });
        
        // Calculate area
        const area = this.calculatePolygonArea();
        
        // Fit map to polygon bounds
        this.map.fitBounds(this.polygon.getBounds(), { padding: [50, 50] });
        
        this.showToast(`Polygon closed! Area: ${this.formatArea(area)}`, 'success');
        
        // Add popup with area info
        this.polygon.bindPopup(`
            <strong>Polygon Complete!</strong><br>
            Points: ${this.points.length}<br>
            Perimeter: ${this.formatDistance(this.totalDistance)}<br>
            Area: ${this.formatArea(area)}
        `).openPopup();
    }
    
    clearAll() {
        // Stop tracking if active
        if (this.isTracking) {
            this.stopTracking();
        }
        
        // Clear points
        this.points = [];
        this.totalDistance = 0;
        
        // Clear path and polygon
        this.pathLine.setLatLngs([]);
        this.polygon.setLatLngs([]);
        this.polygon.setStyle({
            dashArray: '10, 10',
            fillOpacity: 0.3
        });
        this.polygon.closePopup();
        this.polygon.unbindPopup();
        
        // Remove point markers
        this.pointMarkers.forEach(marker => this.map.removeLayer(marker));
        this.pointMarkers = [];
        
        // Update UI
        this.updateStats();
        this.elements.closePolygonBtn.disabled = true;
        this.elements.accuracy.textContent = '-- m';
        
        this.showToast('All data cleared', 'info');
    }
    
    updateUI() {
        if (this.isTracking) {
            this.elements.startBtn.classList.add('hidden');
            this.elements.stopBtn.classList.remove('hidden');
        } else {
            this.elements.startBtn.classList.remove('hidden');
            this.elements.stopBtn.classList.add('hidden');
        }
    }
    
    updateStats() {
        this.elements.pointCount.textContent = this.points.length;
        this.elements.totalDistance.textContent = this.formatDistance(this.totalDistance);
    }
    
    setStatus(type, text) {
        const indicator = this.elements.statusIndicator;
        indicator.className = 'status-indicator ' + type;
        indicator.querySelector('.status-text').textContent = text;
    }
    
    showToast(message, type = 'info') {
        const toast = this.elements.toast;
        toast.querySelector('.toast-message').textContent = message;
        toast.className = 'toast ' + type;
        
        // Force reflow
        void toast.offsetWidth;
        
        toast.classList.add('show');
        
        setTimeout(() => {
            toast.classList.remove('show');
        }, 3000);
    }
    
    // Utility: Calculate distance between two points using Haversine formula
    calculateDistance(lat1, lng1, lat2, lng2) {
        const R = 6371000; // Earth's radius in meters
        const dLat = this.toRad(lat2 - lat1);
        const dLng = this.toRad(lng2 - lng1);
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                  Math.cos(this.toRad(lat1)) * Math.cos(this.toRad(lat2)) *
                  Math.sin(dLng / 2) * Math.sin(dLng / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }
    
    // Utility: Calculate polygon area using Shoelace formula
    calculatePolygonArea() {
        if (this.points.length < 3) return 0;
        
        let area = 0;
        const n = this.points.length;
        
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            const xi = this.points[i].lng;
            const yi = this.points[i].lat;
            const xj = this.points[j].lng;
            const yj = this.points[j].lat;
            
            area += xi * yj;
            area -= xj * yi;
        }
        
        area = Math.abs(area) / 2;
        
        // Convert from degrees to square meters (approximate)
        const avgLat = this.points.reduce((sum, p) => sum + p.lat, 0) / n;
        const metersPerDegree = 111319.9; // at equator
        const latScale = Math.cos(this.toRad(avgLat));
        
        return area * metersPerDegree * metersPerDegree * latScale;
    }
    
    toRad(deg) {
        return deg * Math.PI / 180;
    }
    
    formatDistance(meters) {
        if (meters < 1000) {
            return `${Math.round(meters)} m`;
        }
        return `${(meters / 1000).toFixed(2)} km`;
    }
    
    formatArea(sqMeters) {
        if (sqMeters < 10000) {
            return `${Math.round(sqMeters)} m²`;
        }
        return `${(sqMeters / 10000).toFixed(2)} ha`;
    }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.polygonWalker = new PolygonWalker();
});
