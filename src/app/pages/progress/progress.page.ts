import { Component, OnInit, ViewChild, ElementRef } from '@angular/core';
import { FirebaseService } from '../../services/firebase.service';

@Component({
  selector: 'app-progress',
  templateUrl: './progress.page.html',
  styleUrls: ['./progress.page.scss'],
  standalone: false
})
export class ProgressPage implements OnInit {
  @ViewChild('accuracyChart', { static: false }) accuracyChart!: ElementRef;

  selectedPeriod: string = 'today';
  customStartDate: string = '';
  customEndDate: string = '';
  isPatientMode = false;
  
  chart: any;
  chartLoaded = false;
  isLoading = true;

  // Add Firebase connection status properties
  isFirebaseConnected: boolean = false;
  dataSource: string = 'Loading...';

  overallStats = {
    accuracy: 0,
    avgTimePerCard: 0,
    totalCards: 0,
    skippedCards: 0
  };

  categoryStats = [
    {
      name: 'People',
      icon: '👨‍👩‍👧‍👦',
      accuracy: 0,
      cardsPlayed: 0,
      avgTime: 0
    },
    {
      name: 'Places',
      icon: '🏡',
      accuracy: 0,
      cardsPlayed: 0,
      avgTime: 0
    },
    {
      name: 'Objects',
      icon: '🧸',
      accuracy: 0,
      cardsPlayed: 0,
      avgTime: 0
    }
  ];

  recentSessions: any[] = [];
  insights: any[] = [];

  constructor(private firebaseService: FirebaseService) {}

  async ngOnInit() {
    await this.loadChartJS();
    await this.checkFirebaseConnection();
    await this.loadProgressData();
    this.generateInsights();
    
    if (this.chartLoaded) {
      setTimeout(() => {
        this.createChart();
      }, 100);
    }
  }

  async loadChartJS() {
    try {
      const chartModule = await import('chart.js');
      const { Chart, registerables } = chartModule;
      Chart.register(...registerables);
      (window as any).Chart = Chart;
      this.chartLoaded = true;
    } catch (error) {
      console.warn('Chart.js not available, charts will be disabled');
      this.chartLoaded = false;
    }
  }

  togglePatientMode() {
    this.isPatientMode = !this.isPatientMode;
  }

  async checkFirebaseConnection() {
    try {
      const user = this.firebaseService.getCurrentUser();
      if (user) {
        // Try to fetch a small amount of data to test connection
        await this.firebaseService.getUserGameSessions();
        this.isFirebaseConnected = true;
        this.dataSource = 'Firebase (Cloud)';
        console.log('✅ Firebase connection successful');
      } else {
        this.isFirebaseConnected = false;
        this.dataSource = 'Local Storage (Offline)';
        console.log('❌ No authenticated user');
      }
    } catch (error) {
      this.isFirebaseConnected = false;
      this.dataSource = 'Local Storage (Offline)';
      console.error('❌ Firebase connection failed:', error);
    }
  }

  onPeriodChange() {
    console.log('Period changed to:', this.selectedPeriod);
    
    // Set default dates for custom range
    if (this.selectedPeriod === 'custom' && !this.customStartDate) {
      const today = new Date();
      const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
      
      this.customStartDate = weekAgo.toISOString();
      this.customEndDate = today.toISOString();
    }
    
    this.loadProgressData();
    this.updateChart();
  }

  onCustomDateChange() {
    if (this.customStartDate && this.customEndDate) {
      console.log('Custom date range:', this.customStartDate, 'to', this.customEndDate);
      this.loadProgressData();
      this.updateChart();
    }
  }

  getDateRange(): { start: Date, end: Date } {
    const now = new Date();
    let start: Date;
    let end: Date = now;

    switch (this.selectedPeriod) {
      case 'today':
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
        break;
      case 'week':
        start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      case 'custom':
        start = this.customStartDate ? new Date(this.customStartDate) : new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        end = this.customEndDate ? new Date(this.customEndDate) : now;
        break;
      case 'all':
      default:
        start = new Date(0); // Beginning of time
        break;
    }

    return { start, end };
  }

  async loadProgressData() {
    try {
      this.isLoading = true;
      console.log('🔥 Loading progress data from Firebase...');
      
      // Load game session data from Firebase
      const gameData = await this.getGameSessionData();
      console.log('📊 Firebase game sessions loaded:', gameData.length);
      
      // Calculate overall stats
      this.calculateOverallStats(gameData);
      
      // Calculate category performance
      this.calculateCategoryStats(gameData);
      
      // Load recent sessions
      this.loadRecentSessions(gameData);
      
      // Save progress summary to Firebase
      await this.saveProgressSummary();
      console.log('✅ Progress summary saved to Firebase');
      
    } catch (error) {
      console.error('❌ Error loading progress data:', error);
      // Fallback to localStorage if Firebase fails
      this.loadLocalProgressData();
    } finally {
      this.isLoading = false;
    }
  }

  async getGameSessionData() {
    try {
      const allSessions = await this.firebaseService.getUserGameSessions();
      const { start, end } = this.getDateRange();
      
      // Filter sessions by date range
      const filteredSessions = allSessions.filter(session => {
        const sessionDate = new Date(session.timestamp);
        return sessionDate >= start && sessionDate <= end;
      });
      
      console.log(`Filtered ${filteredSessions.length} sessions from ${allSessions.length} total`);
      return filteredSessions;
      
    } catch (error) {
      console.error('Error loading game sessions:', error);
      return this.getLocalGameSessionData();
    }
  }

  getLocalGameSessionData() {
    try {
      const sessions = localStorage.getItem('gameSessions');
      return sessions ? JSON.parse(sessions) : [];
    } catch (error) {
      console.error('Error loading local game sessions:', error);
      return [];
    }
  }

  async migrateLocalDataToFirebase(localSessions: any[]) {
    try {
      console.log('Migrating local data to Firebase...');
      for (const session of localSessions) {
        await this.firebaseService.saveGameSession(session);
      }
      console.log('Migration completed successfully');
    } catch (error) {
      console.error('Error migrating data to Firebase:', error);
    }
  }

  async createSampleData() {
    const sampleSessions = [
      {
        timestamp: Date.now() - (7 * 24 * 60 * 60 * 1000),
        category: 'people',
        totalQuestions: 10,
        correctAnswers: 8,
        totalTime: 120,
        skipped: 1
      },
      {
        timestamp: Date.now() - (5 * 24 * 60 * 60 * 1000),
        category: 'places',
        totalQuestions: 8,
        correctAnswers: 6,
        totalTime: 95,
        skipped: 0
      },
      {
        timestamp: Date.now() - (3 * 24 * 60 * 60 * 1000),
        category: 'objects',
        totalQuestions: 12,
        correctAnswers: 10,
        totalTime: 140,
        skipped: 2
      },
      {
        timestamp: Date.now() - (1 * 24 * 60 * 60 * 1000),
        category: 'people',
        totalQuestions: 15,
        correctAnswers: 13,
        totalTime: 180,
        skipped: 1
      }
    ];
    
    for (const session of sampleSessions) {
      await this.firebaseService.saveGameSession(session);
    }
  }

  loadLocalProgressData() {
    const gameData = this.getLocalGameSessionData();
    this.calculateOverallStats(gameData);
    this.calculateCategoryStats(gameData);
    this.loadRecentSessions(gameData);
  }

  async saveProgressSummary() {
    try {
      const progressSummary = {
        overallStats: this.overallStats,
        categoryStats: this.categoryStats,
        lastCalculated: new Date().toISOString()
      };
      
      await this.firebaseService.saveUserProgress(progressSummary);
    } catch (error) {
      console.error('Error saving progress summary:', error);
    }
  }

  calculateOverallStats(sessions: any[]) {
    if (sessions.length === 0) {
      this.overallStats = { accuracy: 0, avgTimePerCard: 0, totalCards: 0, skippedCards: 0 };
      return;
    }

    const totalQuestions = sessions.reduce((sum, s) => sum + s.totalQuestions, 0);
    const totalCorrect = sessions.reduce((sum, s) => sum + s.correctAnswers, 0);
    const totalTime = sessions.reduce((sum, s) => sum + s.totalTime, 0);
    const totalSkipped = sessions.reduce((sum, s) => sum + s.skipped, 0);

    this.overallStats = {
      accuracy: Math.round((totalCorrect / totalQuestions) * 100) || 0,
      avgTimePerCard: Math.round(totalTime / totalQuestions) || 0,
      totalCards: totalQuestions,
      skippedCards: totalSkipped
    };
  }

  calculateCategoryStats(sessions: any[]) {
    // Calculate for each category including category-match game
    this.categoryStats.forEach(category => {
      const categoryName = category.name.toLowerCase();
      
      // Get sessions for this category from name-that-memory game
      const categorySessions = sessions.filter(s => s.category === categoryName);
      
      // Get sessions from category-match game and filter by category performance
      const categoryMatchSessions = sessions.filter(s => s.category === 'category-match');
      
      let totalQuestions = 0;
      let totalCorrect = 0;
      let totalTime = 0;

      // Process category-specific sessions
      categorySessions.forEach(session => {
        totalQuestions += session.totalQuestions;
        totalCorrect += session.correctAnswers;
        totalTime += session.totalTime;
      });

      // Process category-match sessions (simplified - you might want to track per-category performance)
      categoryMatchSessions.forEach(session => {
        totalQuestions += session.totalQuestions;
        totalCorrect += session.correctAnswers;
        totalTime += session.totalTime;
      });

      category.cardsPlayed = totalQuestions;
      category.accuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
      category.avgTime = totalQuestions > 0 ? Math.round(totalTime / totalQuestions) : 0;
    });
  }

  loadRecentSessions(sessions: any[]) {
    this.recentSessions = sessions
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 5)
      .map(session => ({
        date: new Date(session.timestamp),
        category: session.category.charAt(0).toUpperCase() + session.category.slice(1),
        accuracy: Math.round((session.correctAnswers / session.totalQuestions) * 100),
        correctAnswers: session.correctAnswers,
        totalQuestions: session.totalQuestions,
        duration: Math.round(session.totalTime / 60),
        skipped: session.skipped
      }));
  }

  async createChart() {
    if (!this.accuracyChart || !this.chartLoaded || !(window as any).Chart) {
      console.log('Chart creation failed - missing requirements');
      return;
    }

    const ctx = this.accuracyChart.nativeElement.getContext('2d');
    const chartData = await this.getChartData();

    // Destroy existing chart if it exists
    if (this.chart) {
      this.chart.destroy();
    }

    this.chart = new (window as any).Chart(ctx, {
      type: 'line',
      data: {
        labels: chartData.labels,
        datasets: [{
          label: 'Accuracy %',
          data: chartData.data,
          borderColor: '#4caf50',
          backgroundColor: 'rgba(76, 175, 80, 0.1)',
          borderWidth: 3,
          fill: true,
          tension: 0.4,
          pointBackgroundColor: '#4caf50',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
          pointRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: {
            beginAtZero: true,
            max: 100,
            ticks: {
              callback: function(value: any) {
                return value + '%';
              }
            },
            grid: {
              color: 'rgba(0, 0, 0, 0.1)'
            }
          },
          x: {
            grid: {
              color: 'rgba(0, 0, 0, 0.1)'
            }
          }
        },
        plugins: {
          legend: {
            display: false
          },
          tooltip: {
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            titleColor: '#ffffff',
            bodyColor: '#ffffff',
            borderColor: '#4caf50',
            borderWidth: 1
          }
        }
      }
    });
    
    console.log('Chart created successfully');
  }

  async getChartData() {
    const sessions = await this.getGameSessionData();
    
    if (sessions.length === 0) {
      // Return sample chart data if no sessions exist
      return {
        labels: ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5'],
        data: [75, 80, 85, 82, 88]
      };
    }
    
    const groupedData = this.groupSessionsByDate(sessions);
    
    return {
      labels: Object.keys(groupedData).slice(-7), // Last 7 days
      data: Object.values(groupedData).slice(-7).map((sessions: any) => {
        const totalQuestions = sessions.reduce((sum: number, s: any) => sum + s.totalQuestions, 0);
        const totalCorrect = sessions.reduce((sum: number, s: any) => sum + s.correctAnswers, 0);
        return Math.round((totalCorrect / totalQuestions) * 100) || 0;
      })
    };
  }

  groupSessionsByDate(sessions: any[]) {
    const grouped: { [key: string]: any[] } = {};
  
    sessions.forEach(session => {
      const date = new Date(session.timestamp).toLocaleDateString();
      if (!grouped[date]) {
        grouped[date] = [];
      }
      grouped[date].push(session);
    });
  
    return grouped;
  }

  async updateChart() {
    if (this.chart) {
      const chartData = await this.getChartData();
      this.chart.data.labels = chartData.labels;
      this.chart.data.datasets[0].data = chartData.data;
      this.chart.update();
    }
  }

  generateInsights() {
    this.insights = [];

    // Accuracy insight
    if (this.overallStats.accuracy >= 80) {
      this.insights.push({
        icon: '🎉',
        title: 'Excellent Performance!',
        message: `Great job! Your accuracy of ${this.overallStats.accuracy}% shows strong memory retention.`
      });
    } else if (this.overallStats.accuracy >= 60) {
      this.insights.push({
        icon: '👍',
        title: 'Good Progress',
        message: `You're doing well with ${this.overallStats.accuracy}% accuracy. Keep practicing!`
      });
    } else {
      this.insights.push({
        icon: '💪',
        title: 'Room for Improvement',
        message: 'Consider reviewing cards more frequently to improve recognition.'
      });
    }

    // Time insight
    if (this.overallStats.avgTimePerCard > 10) {
      this.insights.push({
        icon: '⏰',
        title: 'Take Your Time',
        message: 'No rush! Taking time to think helps with memory formation.'
      });
    }

    // Category insight
    const bestCategory = this.categoryStats.reduce((best, current) => 
      current.accuracy > best.accuracy ? current : best
    );
    
    if (bestCategory.accuracy > 0) {
      this.insights.push({
        icon: '🌟',
        title: 'Strongest Category',
        message: `You excel at ${bestCategory.name} with ${bestCategory.accuracy}% accuracy!`
      });
    }
  }

  getAccuracyClass(accuracy: number): string {
    if (accuracy >= 80) return 'excellent';
    if (accuracy >= 60) return 'good';
    return 'needs-improvement';
  }

  async exportData() {
    try {
      const allData = {
        overallStats: this.overallStats,
        categoryStats: this.categoryStats,
        recentSessions: this.recentSessions,
        exportDate: new Date().toISOString(),
        source: 'firebase'
      };

      const dataStr = JSON.stringify(allData, null, 2);
      const dataBlob = new Blob([dataStr], { type: 'application/json' });
      
      const link = document.createElement('a');
      link.href = URL.createObjectURL(dataBlob);
      link.download = `progress-report-${new Date().toISOString().split('T')[0]}.json`;
      link.click();
    } catch (error) {
      console.error('Error exporting data:', error);
    }
  }

  // Static method for other pages to save game sessions
  static async saveGameSession(firebaseService: FirebaseService, sessionData: {
    category: string;
    totalQuestions: number;
    correctAnswers: number;
    skipped: number;
    totalTime: number;
    timestamp?: number;
  }) {
    try {
      const sessionWithTimestamp = {
        ...sessionData,
        timestamp: sessionData.timestamp || Date.now()
      };

      // Save to Firebase
      await firebaseService.saveGameSession(sessionWithTimestamp);
      
      // Also save to localStorage as backup
      const sessions = JSON.parse(localStorage.getItem('gameSessions') || '[]');
      sessions.push(sessionWithTimestamp);
      localStorage.setItem('gameSessions', JSON.stringify(sessions));
      
    } catch (error) {
      console.error('Error saving game session:', error);
      // Fallback to localStorage only
      const sessions = JSON.parse(localStorage.getItem('gameSessions') || '[]');
      sessions.push(sessionData);
      localStorage.setItem('gameSessions', JSON.stringify(sessions));
    }
  }

  // Add this method for testing
  async testFirebaseConnection() {
    try {
      console.log('🧪 Testing Firebase connection...');
      
      // Test saving a session
      const testSession = {
        category: 'test',
        totalQuestions: 1,
        correctAnswers: 1,
        totalTime: 10,
        skipped: 0,
        timestamp: Date.now()
      };
      
      await this.firebaseService.saveGameSession(testSession);
      console.log('✅ Test session saved to Firebase');
      
      // Test loading sessions
      const sessions = await this.firebaseService.getUserGameSessions();
      console.log('✅ Sessions loaded from Firebase:', sessions.length);
      
      alert('Firebase connection test successful! Check console for details.');
      
    } catch (error) {
      console.error('❌ Firebase test failed:', error);
      alert('Firebase connection test failed! Check console for details.');
    }
  }
}











