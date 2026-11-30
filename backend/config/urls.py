from django.urls import include, path

urlpatterns = [
    path("api/v1/", include("apps.accounts.api")),
    path("api/v1/", include("apps.authorization.api")),
    path("api/v1/", include("apps.projects.api")),
    path("api/v1/", include("apps.catalog.api")),
    path("api/v1/", include("apps.measurements.api")),
    path("api/v1/", include("apps.templates.api")),
    path("api/v1/", include("apps.assets.api")),
    path("api/v1/", include("apps.notes.api")),
    path("api/v1/", include("apps.reviews.api")),
    path("api/v1/", include("apps.comments.api")),
    path("api/v1/", include("apps.audit.api")),
    path("api/v1/", include("apps.search.api")),
    path("api/v1/", include("apps.exports.api")),
    path("api/v1/", include("apps.operations.api")),
    path("api/v1/", include("apps.imports.api")),
    path("api/v1/", include("apps.analytics.api")),
    path("api/v1/", include("apps.tickets.api")),
    path("api/v1/", include("apps.mentions.api")),
]
