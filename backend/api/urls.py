from django.urls import path

from api import views

urlpatterns = [
    # public
    path('health/', views.HealthView.as_view()),
    path('api/v1/rates/', views.RatesView.as_view()),
    path('api/v1/public/recent-confirmations/', views.PublicRecentConfirmationsView.as_view()),
    path('api/v1/auth/register/', views.RegisterView.as_view()),
    path('api/v1/auth/login/', views.LoginView.as_view()),
    # authenticated
    path('api/v1/auth/me/', views.MeView.as_view()),
    path('api/v1/auth/logout/', views.LogoutView.as_view()),
    path('api/v1/auth/logout-all/', views.LogoutAllView.as_view()),
    path('api/v1/auth/password/', views.PasswordView.as_view()),
    path('api/v1/wallet/challenge/', views.WalletChallengeView.as_view()),
    path('api/v1/wallet/proof/', views.WalletProofView.as_view()),
    path('api/v1/wallet/', views.WalletView.as_view()),
    path('api/v1/mpesa/cashout/', views.MpesaCashoutView.as_view()),
    path('api/v1/mpesa/payouts/', views.MpesaPayoutListView.as_view()),
    path('api/v1/mpesa/result/', views.MpesaResultView.as_view()),
    path('api/v1/mpesa/timeout/', views.MpesaTimeoutView.as_view()),
    path('api/v1/scans/', views.ScanListCreateView.as_view()),
    path('api/v1/scans/<str:scan_id>/', views.ScanDetailView.as_view()),
    path('api/v1/balance/', views.BalanceView.as_view()),
    path('api/v1/collection-points/', views.CollectionPointListView.as_view()),
    path('api/v1/verifications/', views.VerificationCreateView.as_view()),
    path('api/v1/verifications/preview/', views.VerificationPreviewView.as_view()),
    path('api/v1/rewards/<str:reward_id>/retry-settlement/', views.RetrySettlementView.as_view()),
    path('api/v1/recycler/dashboard/', views.RecyclerDashboardView.as_view()),
    path('api/v1/recycler/verifications/', views.RecyclerVerificationsView.as_view()),
    path('api/v1/admin/expire/', views.AdminExpireView.as_view()),
    path('api/v1/admin/auth-health/', views.AuthHealthView.as_view()),
]
