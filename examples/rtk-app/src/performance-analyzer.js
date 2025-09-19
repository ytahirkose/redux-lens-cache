// Performance analyzer for Redux vs Lens Cache comparison
class PerformanceAnalyzer {
    constructor() {
        this.renderCounts = new Map();
        this.startTime = 0;
        this.isAnalyzing = false;
    }
    startAnalysis() {
        this.renderCounts.clear();
        this.startTime = performance.now();
        this.isAnalyzing = true;
        console.log('🔍 Performance analysis started');
    }
    stopAnalysis() {
        if (!this.isAnalyzing)
            return;
        const endTime = performance.now();
        const totalTime = endTime - this.startTime;
        console.log('📊 Performance Analysis Results:');
        console.log('⏱️  Total time:', totalTime.toFixed(2), 'ms');
        console.log('📈 Render counts:');
        let totalRenders = 0;
        this.renderCounts.forEach((count, component) => {
            console.log(`  ${component}: ${count} renders`);
            totalRenders += count;
        });
        console.log('🎯 Total renders:', totalRenders);
        console.log('⚡ Average render time:', (totalTime / totalRenders).toFixed(2), 'ms per render');
        this.isAnalyzing = false;
    }
    logRender(componentName) {
        if (!this.isAnalyzing)
            return;
        const currentCount = this.renderCounts.get(componentName) || 0;
        this.renderCounts.set(componentName, currentCount + 1);
    }
    getRenderCount(componentName) {
        return this.renderCounts.get(componentName) || 0;
    }
}
export const analyzer = new PerformanceAnalyzer();
// Make it available globally for easy testing
window.analyzer = analyzer;
